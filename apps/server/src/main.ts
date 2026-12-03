import http from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { isValidRoomId, YJS_PATH } from '@battlemap/shared';
import { createApiHandler } from './api.js';
import { config } from './config.js';
import { DocStore } from './doc-store.js';
import { RoomRegistry } from './rooms.js';
import { createStaticHandler } from './static-files.js';

const store = new DocStore(config.dataDir);
const rooms = new RoomRegistry(store, config);
const serveStatic = createStaticHandler(config.clientDir);
const handleApi = createApiHandler(config.dataDir, { isRoomLoaded: (id) => rooms.has(id) });

const server = http.createServer((req, res) => {
  if (req.url === '/healthz') {
    res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
    return;
  }
  void handleApi(req, res).then((handled) => {
    if (!handled) serveStatic(req, res);
  });
});

// ws allows 100 MB per message by default; 16 MB still fits a full sync of a very large room.
const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });
const alive = new WeakMap<WebSocket, boolean>();

server.on('upgrade', (req, socket, head) => {
  const pathname = URL.parse(req.url ?? '/', 'http://localhost')?.pathname ?? '';
  const prefix = `${YJS_PATH}/`;
  const roomId = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : '';
  if (!isValidRoomId(roomId)) {
    socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (conn) => {
    alive.set(conn, true);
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

// Heartbeat: detects dead connections and keeps idle ones open behind proxies.
const heartbeat = setInterval(() => {
  for (const conn of wss.clients) {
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
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received, saving rooms…`);
  clearInterval(heartbeat);
  server.close();
  for (const conn of wss.clients) conn.close(1012, 'Server restarting');
  await rooms.flushAll();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
