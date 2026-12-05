import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { ACCESS_ENDED_CLOSE_CODE, isValidRoomId, YJS_PATH } from '@battlemap/shared';
import { createApiHandler } from './api.js';
import { runAuthCommand } from './auth-cli.js';
import { createGate } from './auth-gate.js';
import { AuthStore } from './auth-store.js';
import { config } from './config.js';
import { DocStore } from './doc-store.js';
import { RoomRegistry } from './rooms.js';
import { createSecurityHeaders, inlineScriptHashes, isSameOrigin } from './security.js';
import { createStaticHandler } from './static-files.js';

// `node main.mjs auth <command>`: manage invites from the command line instead of serving.
if (process.argv[2] === 'auth') {
  try {
    console.log(runAuthCommand(process.argv.slice(3), config.dataDir, config.publicUrl));
  } catch (err) {
    console.error((err as Error).message);
    process.exitCode = 1;
  }
} else {
  startServer();
}

function readIndexHtml(): string {
  try {
    return fs.readFileSync(path.join(config.clientDir, 'index.html'), 'utf8');
  } catch {
    return ''; // client not built yet (development); the static handler says so
  }
}

function rejectUpgrade(socket: import('node:stream').Duplex, status: string): void {
  socket.write(`HTTP/1.1 ${status}\r\n\r\n`);
  socket.destroy();
}

function startServer(): void {
  const store = new DocStore(config.dataDir);
  const rooms = new RoomRegistry(store, config);
  const auth = new AuthStore(config.dataDir);
  const gate = createGate(auth, {
    enabled: config.authEnabled,
    secureCookies: config.secureCookies,
  });
  const serveStatic = createStaticHandler(config.clientDir);
  const handleApi = createApiHandler(config.dataDir, {
    isRoomLoaded: (id) => rooms.has(id),
    auth,
  });
  const securityHeaders = createSecurityHeaders(inlineScriptHashes(readIndexHtml()));

  const server = http.createServer((req, res) => {
    securityHeaders(req, res);
    if (req.url === '/healthz') {
      res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD' && !isSameOrigin(req)) {
      res.writeHead(403, { 'content-type': 'text/plain' }).end('Forbidden');
      return;
    }
    const person = gate.check(req, res);
    if (person === false) return;
    void handleApi(req, res, person).then((handled) => {
      if (!handled) serveStatic(req, res);
    });
  });

  // ws allows 100 MB per message by default; 16 MB still fits a full sync of a very large room.
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });
  const alive = new WeakMap<WebSocket, boolean>();
  /** Session behind each connection, to close it when the person's access ends. */
  const sessionOf = new WeakMap<WebSocket, string>();

  server.on('upgrade', (req, socket, head) => {
    const pathname = URL.parse(req.url ?? '/', 'http://localhost')?.pathname ?? '';
    const prefix = `${YJS_PATH}/`;
    const roomId = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : '';
    if (!isValidRoomId(roomId)) return rejectUpgrade(socket, '400 Bad Request');
    if (!isSameOrigin(req)) return rejectUpgrade(socket, '403 Forbidden');
    const access = gate.resolveUpgrade(req);
    if (access === undefined) return rejectUpgrade(socket, '401 Unauthorized');
    wss.handleUpgrade(req, socket, head, (conn) => {
      alive.set(conn, true);
      if (access) {
        sessionOf.set(conn, access.sessionHash);
        // The client connects only after joining, so this is the person's room list (D20).
        auth.recordVisit(access.person.id, roomId);
      }
      conn.on('pong', () => alive.set(conn, true));
      try {
        rooms.get(roomId).addConnection(conn);
      } catch (err) {
        // E.g. an unreadable room file: fail this room only, never crash the server for every room.
        console.error(`[room ${roomId}] failed to open`, err);
        conn.close(1011, 'Room could not be opened');
      }
    });
  });

  // Heartbeat: detects dead connections and keeps idle ones open behind proxies. Also picks up
  // invite changes from the command line and closes connections whose access has ended.
  const heartbeat = setInterval(() => {
    auth.refresh();
    for (const conn of wss.clients) {
      const session = sessionOf.get(conn);
      if (session && !auth.isSessionValid(session)) {
        conn.close(ACCESS_ENDED_CLOSE_CODE, 'Access ended');
        continue;
      }
      if (!alive.get(conn)) {
        conn.terminate();
        continue;
      }
      alive.set(conn, false);
      conn.ping();
    }
  }, config.pingIntervalMs);

  server.listen(config.port, config.host, () => {
    console.log(`Battlemap server listening on http://${config.host}:${config.port}`);
    console.log(`  data:   ${config.dataDir}`);
    console.log(`  client: ${config.clientDir}`);
    if (!config.authEnabled) console.log('  invite gate OFF (AUTH=off) – development only');
  });

  let shuttingDown = false;
  async function shutdown(signal: string): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received, saving rooms…`);
    clearInterval(heartbeat);
    server.close();
    for (const conn of wss.clients) conn.close(1012, 'Server restarting');
    auth.save();
    await rooms.flushAll();
    process.exit(0);
  }
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}
