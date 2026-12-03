import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

/**
 * Serves the built Angular app. Unknown paths without a file extension fall back to
 * index.html so client-side routes (e.g. /r/my-room) work on reload.
 */
export function createStaticHandler(rootDir: string) {
  const root = path.resolve(rootDir);
  const indexFile = path.join(root, 'index.html');

  return (req: IncomingMessage, res: ServerResponse): void => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end();
      return;
    }
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
    } catch {
      res.writeHead(400).end();
      return;
    }

    const candidate = path.resolve(root, `.${pathname}`);
    if (candidate !== root && !candidate.startsWith(root + path.sep)) {
      res.writeHead(403).end();
      return;
    }

    let file = candidate;
    let isFile = false;
    try {
      isFile = fs.statSync(file).isFile();
    } catch {
      isFile = false;
    }
    if (!isFile) {
      if (path.extname(pathname) !== '') {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
        return;
      }
      file = indexFile;
      if (!fs.existsSync(file)) {
        res
          .writeHead(503, { 'content-type': 'text/plain; charset=utf-8' })
          .end('Client not built yet. Run "npm run build".');
        return;
      }
    }

    const isIndex = file === indexFile;
    // Hashed bundle files (e.g. main-AB12CD34.js) can be cached forever; index.html must always
    // be fresh; other public assets (icons, manifest) keep their name, so cache them only briefly.
    const isHashed = /-[A-Za-z0-9]{8}\.[a-z0-9]+$/.test(path.basename(file));
    res.writeHead(200, {
      'content-type': MIME_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      'cache-control': isIndex
        ? 'no-cache'
        : isHashed
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=86400',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    // pipeline handles read errors (file gone mid-deploy); a bare pipe would crash the process.
    pipeline(fs.createReadStream(file), res, () => undefined);
  };
}
