// Whole-group test: a GM and six players connected at once, all moving tokens, drawing,
// erasing and undoing concurrently (with one player dropping out and back in), then checks
// that every client and the server's saved state end up identical.
// Also exercises the HTTP API (GM password, image upload).
//
// Usage: node scripts/group-test.mjs
//        SERVER_ENTRY=release/server/main.mjs CLIENT_DIR=release/client node scripts/group-test.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(repoRoot, 'apps/client/package.json'));
const Y = require('yjs');
const { WebsocketProvider } = require('y-websocket');
const RawWebSocket = require('ws');
import { inviteAndJoin, webSocketWithCookie } from './test-invite.mjs';

const PORT = 3912;
const BASE = `http://127.0.0.1:${PORT}`;
const ROOM = 'group-test';
const PLAYERS = 6;
const ROUNDS = 40;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'battlemap-group-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (n) => Math.floor(Math.random() * n);
const serverEntry = path.resolve(
  process.env.SERVER_ENTRY ?? path.join(repoRoot, 'apps/server/dist/main.js'),
);
let server;
let failures = 0;
// Everyone gets past the invite gate (D20) with the same test invite.
let WebSocket = RawWebSocket;

function check(ok, label) {
  console.log(`  ${ok ? '✓' : '✗'} ${label}`);
  if (!ok) failures++;
}

function startServer() {
  server = spawn('node', [serverEntry], {
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      DATA_DIR: dataDir,
      SAVE_DEBOUNCE_MS: '100',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return new Promise((resolve) =>
    server.stdout.on('data', (d) => d.toString().includes('listening') && resolve()),
  );
}

async function stopServer() {
  const exited = new Promise((r) => server.once('exit', r));
  server.kill('SIGTERM');
  await exited;
}

function connect(name) {
  const doc = new Y.Doc();
  const provider = new WebsocketProvider(`ws://127.0.0.1:${PORT}/yjs`, ROOM, doc, {
    WebSocketPolyfill: WebSocket,
    disableBc: true,
    maxBackoffTime: 500,
  });
  const id = `${name.toLowerCase()}-id`;
  provider.awareness.setLocalStateField('user', { id, name, color: '#123456' });
  const undo = new Y.UndoManager([doc.getMap('tokens'), doc.getMap('strokes')], {
    captureTimeout: 0,
  });
  return {
    name,
    id,
    doc,
    provider,
    undo,
    tokens: doc.getMap('tokens'),
    strokes: doc.getMap('strokes'),
  };
}

async function waitFor(check, label, timeout = 10000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeout) throw new Error(`Timed out: ${label}`);
    await sleep(25);
  }
}

function snapshot(client) {
  const tokens = [...client.tokens.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
  const strokes = [...client.strokes.keys()].sort();
  return JSON.stringify({ tokens, strokes });
}

async function apiTests() {
  console.log('API');
  const gm = (body) =>
    fetch(`${BASE}/api/rooms/${ROOM}/gm`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  check(
    (await (await fetch(`${BASE}/api/rooms/${ROOM}/gm`)).json()).hasPassword === false,
    'new room has no GM password',
  );
  check(
    (await gm({ action: 'claim', password: 'ab' })).status === 400,
    'too-short password rejected',
  );
  check(
    (await gm({ action: 'claim', password: 'dragon-test' })).status === 200,
    'GM password claimed',
  );
  check(
    (await gm({ action: 'claim', password: 'other-test' })).status === 409,
    'second claim rejected',
  );
  check(
    (await gm({ action: 'login', password: 'dragon-test' })).status === 200,
    'GM login with correct password',
  );
  check(
    (await gm({ action: 'login', password: 'nope' })).status === 401,
    'wrong password rejected',
  );
  let last = 0;
  for (let i = 0; i < 10; i++)
    last = (await gm({ action: 'login', password: `wrong-${i}` })).status;
  check(last === 429, 'repeated wrong passwords are rate-limited');
  const gmFile = fs.readFileSync(path.join(dataDir, 'rooms', `${ROOM}.gm.json`), 'utf8');
  check(!gmFile.includes('dragon-test'), 'password is stored hashed, not in plain text');

  // A real 1×1 PNG.
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  const upload = await fetch(`${BASE}/api/rooms/${ROOM}/images`, { method: 'POST', body: png });
  const { url } = await upload.json();
  check(
    upload.status === 201 && /^\/uploads\/group-test\/[a-f0-9]{64}\.png$/.test(url),
    'image upload returns a URL',
  );
  const image = await fetch(`${BASE}${url}`);
  check(
    image.status === 200 && image.headers.get('content-type') === 'image/png',
    'uploaded image is served as image/png',
  );
  const fake = await fetch(`${BASE}/api/rooms/${ROOM}/images`, {
    method: 'POST',
    body: '<script>alert(1)</script>',
  });
  check(fake.status === 415, 'non-image upload rejected');
  const big = await fetch(`${BASE}/api/rooms/${ROOM}/images`, {
    method: 'POST',
    body: Buffer.alloc(11 * 1024 * 1024),
  });
  check(big.status === 413, 'oversized upload rejected');
  check(
    (await fetch(`${BASE}/uploads/${ROOM}/..%2F..%2Frooms%2F${ROOM}.gm.json`)).status === 404,
    'upload path traversal blocked',
  );
}

async function groupTest() {
  console.log(`Group: 1 GM + ${PLAYERS} players`);
  const clients = [
    connect('GM'),
    ...Array.from({ length: PLAYERS }, (_, i) => connect(`Player${i + 1}`)),
  ];
  await waitFor(() => clients.every((c) => c.provider.synced), 'all synced');
  check(true, `${clients.length} clients connected`);

  // Each player puts two tokens on the map (character + familiar); the GM adds five enemies.
  for (const c of clients) {
    const count = c.name === 'GM' ? 5 : 2;
    for (let i = 0; i < count; i++) {
      const id = `${c.name}-t${i}`;
      c.tokens.set(id, {
        id,
        col: rand(24),
        row: rand(16),
        size: 1,
        label: 'X',
        color: '#888',
        ownerId: c.name === 'GM' ? undefined : c.id,
      });
    }
  }
  await waitFor(
    () => clients.every((c) => c.tokens.size === 5 + PLAYERS * 2),
    'all tokens everywhere',
  );
  check(true, `${5 + PLAYERS * 2} tokens visible to everyone`);

  // Chaos: everyone acts at the same time for ROUNDS rounds.
  const dropout = clients[3];
  let started = Date.now();
  await Promise.all(
    clients.map(async (c, index) => {
      for (let round = 0; round < ROUNDS; round++) {
        if (c === dropout && round === 10) c.provider.disconnect(); // drops out…
        if (c === dropout && round === 25) c.provider.connect(); // …and comes back
        const action = rand(10);
        const tokenIds = [...c.tokens.keys()];
        if (action < 5 && tokenIds.length) {
          // move a token (sometimes someone else's – allowed)
          const id = tokenIds[rand(tokenIds.length)];
          const t = c.tokens.get(id);
          if (t) c.doc.transact(() => c.tokens.set(id, { ...t, col: rand(24), row: rand(16) }));
        } else if (action < 8) {
          const id = `${c.name}-s${round}`;
          const points = Array.from({ length: 40 }, () => rand(1200));
          c.doc.transact(() =>
            c.strokes.set(id, {
              id,
              points,
              color: '#222',
              width: 6,
              authorId: c.id,
              createdAt: Date.now(),
            }),
          );
        } else if (action < 9) {
          const strokeIds = [...c.strokes.keys()];
          if (strokeIds.length)
            c.doc.transact(() => c.strokes.delete(strokeIds[rand(strokeIds.length)]));
        } else {
          c.undo.undo();
        }
        c.provider.awareness.setLocalStateField('drag', {
          tokenId: 'x',
          x: rand(1000),
          y: rand(800),
        });
        await sleep(5 + rand(20) + index);
      }
    }),
  );
  const elapsed = Date.now() - started;
  check(
    true,
    `${clients.length * ROUNDS} concurrent actions in ${elapsed} ms (incl. one dropout/rejoin)`,
  );

  started = Date.now();
  await waitFor(
    () => clients.every((c) => c.provider.wsconnected && c.provider.synced),
    'all reconnected',
  );
  await waitFor(() => new Set(clients.map(snapshot)).size === 1, 'converged', 15000);
  check(
    true,
    `all ${clients.length} clients converged to the same map in ${Date.now() - started} ms`,
  );
  const reference = snapshot(clients[0]);
  console.log(
    `    (${clients[0].tokens.size} tokens, ${clients[0].strokes.size} lines on the map)`,
  );

  await waitFor(() => {
    const states = new Set(
      clients.map(
        (c) => [...c.provider.awareness.getStates().values()].filter((s) => s.user).length,
      ),
    );
    return states.size === 1 && states.has(clients.length);
  }, 'presence');
  check(true, `everyone sees all ${clients.length} people online`);

  // Everyone leaves; a fresh client after a server restart must see the identical map.
  clients.forEach((c) => c.provider.destroy());
  await stopServer();
  await startServer();
  const late = connect('Latecomer');
  await waitFor(() => late.provider.synced, 'late synced');
  check(snapshot(late) === reference, 'map saved on the server matches what everyone saw');
  late.provider.destroy();
}

try {
  await startServer();
  const { cookie } = await inviteAndJoin(serverEntry, dataDir, BASE, 'Tester');
  WebSocket = webSocketWithCookie(RawWebSocket, cookie);
  const rawFetch = globalThis.fetch;
  globalThis.fetch = (url, init = {}) =>
    rawFetch(url, { ...init, headers: { ...init.headers, cookie } });
  await apiTests();
  await groupTest();
  console.log(failures === 0 ? 'All group tests passed.' : `${failures} check(s) failed.`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  if (server && server.exitCode === null) await stopServer();
  fs.rmSync(dataDir, { recursive: true, force: true });
  process.exit();
}
