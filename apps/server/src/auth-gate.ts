import type { IncomingMessage, ServerResponse } from 'node:http';
import { API_PATH, JOIN_PATH, UPLOADS_PATH } from '@battlemap/shared';
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE_MS,
  sessionIdFromCookie,
  type AuthStore,
  type Person,
} from './auth-store.js';
import { AttemptLimiter } from './gm-store.js';
import { clientAddress } from './security.js';

/** Files the private page itself uses; everything else needs a session. */
const OPEN_FILES = new Set(['/favicon.svg', '/favicon.ico']);

/**
 * Standalone page for people without access. Not part of the Angular app, which is gated too.
 * Plain system font, Paper light/dark colours (contrast above WCAG AA), no script.
 */
function page(title: string, text: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Battlemap</title>
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; font: 1.05rem/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    background: #f4f1ea; color: #222; }
  main { max-width: 26rem; margin: 18vh auto 0; padding: 1.5rem; background: #fff;
    border-radius: 12px; box-shadow: 0 1px 3px rgba(0, 0, 0, .15); }
  h1 { font-size: 1.4rem; margin: 0 0 .5rem; }
  p { margin: .5rem 0 0; }
  @media (prefers-color-scheme: dark) {
    body { background: #16191d; color: #ececec; }
    main { background: #23272d; }
  }
</style>
</head>
<body><main><h1>${title}</h1><p>${text}</p></main></body>
</html>`;
}

const PRIVATE_PAGE = page(
  'Battlemap is private',
  'It’s by invitation only. Ask your GM for your personal link and open it on this device.',
);
const BAD_LINK_PAGE = page('This link no longer works', 'Ask your GM for a new personal link.');
const TOO_MANY_PAGE = page('Too many tries', 'Please wait a few minutes and open your link again.');

function sendPage(res: ServerResponse, status: number, html: string): void {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(html);
}

export interface GateOptions {
  enabled: boolean;
  secureCookies: boolean;
}

export function sessionCookie(sessionId: string, secure: boolean): string {
  return [
    `${SESSION_COOKIE}=${sessionId}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_MAX_AGE_MS / 1000)}`,
    secure ? 'Secure' : '',
  ]
    .filter(Boolean)
    .join('; ');
}

/**
 * The invite gate (D20), default deny. `check` runs first for every HTTP request: it answers
 * /join and turns away everyone without a valid session. Returns the person when the request may
 * go on, `null` when the gate is off, or `false` when the gate already answered.
 */
export function createGate(store: AuthStore, options: GateOptions) {
  const failedJoins = new AttemptLimiter(20, 10 * 60_000);

  function join(req: IncomingMessage, res: ServerResponse, url: URL): void {
    const key = clientAddress(req);
    if (failedJoins.isBlocked(key)) return sendPage(res, 429, TOO_MANY_PAGE);
    const result = store.join(url.searchParams.get('k') ?? '');
    if (!result) {
      failedJoins.recordFailure(key);
      return sendPage(res, 404, BAD_LINK_PAGE);
    }
    res.writeHead(302, {
      location: '/',
      'set-cookie': sessionCookie(result.sessionId, options.secureCookies),
      'cache-control': 'no-store',
    });
    res.end();
  }

  return {
    check(req: IncomingMessage, res: ServerResponse): Person | null | false {
      if (!options.enabled) return null;
      const url = URL.parse(req.url ?? '/', 'http://localhost');
      const pathname = url?.pathname ?? '/';
      if (url && pathname === JOIN_PATH) {
        join(req, res, url);
        return false;
      }
      const resolved = store.resolve(req.headers.cookie);
      if (resolved) {
        if (resolved.renew) {
          const value = sessionIdFromCookie(req.headers.cookie);
          if (value) res.setHeader('set-cookie', sessionCookie(value, options.secureCookies));
        }
        return resolved.person;
      }
      if (OPEN_FILES.has(pathname) && (req.method === 'GET' || req.method === 'HEAD')) {
        return null;
      }
      if (pathname.startsWith(`${API_PATH}/`) || pathname.startsWith(`${UPLOADS_PATH}/`)) {
        res.writeHead(401, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
        });
        res.end(JSON.stringify({ error: 'no-access' }));
      } else {
        sendPage(res, 401, PRIVATE_PAGE);
      }
      return false;
    },

    /** For the WebSocket upgrade: the session hash and person, or undefined. */
    resolveUpgrade(req: IncomingMessage) {
      if (!options.enabled) return null;
      const resolved = store.resolve(req.headers.cookie);
      return resolved ? { person: resolved.person, sessionHash: resolved.session.hash } : undefined;
    },
  };
}
