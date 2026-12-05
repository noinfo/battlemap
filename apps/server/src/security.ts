import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * The client's address for rate limits. Behind the Uberspace nginx proxy, nginx appends the
 * address it saw to X-Forwarded-For, so the last entry is the real one; earlier entries can be
 * set freely by the client.
 * shortcut: assumes the server is only reachable through one proxy (Uberspace), revisit if the
 * port is ever exposed directly or a second proxy is added.
 */
export function clientAddress(req: IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  const header = Array.isArray(forwarded) ? forwarded.join(',') : forwarded;
  const last = header?.split(',').pop()?.trim();
  return last || req.socket.remoteAddress || 'unknown';
}

/**
 * Browsers send Origin on POST and WebSocket requests. A request whose Origin is another site is
 * refused. No Origin (scripts, old browsers on GET) is allowed: the session cookie is SameSite=Lax
 * anyway, so this is a second line of defence.
 */
export function isSameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = URL.parse(origin)?.host;
  if (!host) return false;
  const forwardedHost = req.headers['x-forwarded-host'];
  return host === req.headers.host || host === forwardedHost;
}

/** sha256 hashes of the inline <script> blocks in index.html, for the CSP. */
export function inlineScriptHashes(html: string): string[] {
  const hashes: string[] = [];
  for (const match of html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
    const body = match[1] ?? '';
    if (body.trim() === '') continue;
    hashes.push(`'sha256-${crypto.createHash('sha256').update(body).digest('base64')}'`);
  }
  return hashes;
}

/**
 * Security headers for every answer. Scripts only from this site plus the known inline scripts of
 * index.html; styles may be inline (Angular component styles); no framing; no referrer, because
 * room names and invite links are in URLs.
 */
export function createSecurityHeaders(scriptHashes: string[]) {
  const scriptSrc = ["'self'", ...scriptHashes].join(' ');
  return (req: IncomingMessage, res: ServerResponse): void => {
    // Older Safari doesn't count ws:/wss: on the same host as 'self', so name the host. Only
    // characters that can appear in a host name get through.
    const host = (req.headers.host ?? '').replace(/[^a-zA-Z0-9.:[\]-]/g, '');
    const sockets = host ? ` wss://${host} ws://${host}` : '';
    res.setHeader(
      'content-security-policy',
      [
        "default-src 'self'",
        `script-src ${scriptSrc}`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self'",
        `connect-src 'self'${sockets}`,
        "manifest-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ].join('; '),
    );
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=()');
  };
}
