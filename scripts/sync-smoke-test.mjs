// End-to-end smoke test for the sync server: two clients, server restart, offline edits.
// Usage: node scripts/sync-smoke-test.mjs   (builds must exist; starts its own server)
// SERVER_ENTRY=release/server/main.mjs CLIENT_DIR=release/client node scripts/sync-smoke-test.mjs  → tests a release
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
import { authCommand, inviteAndJoin, webSocketWithCookie } from './test-invite.mjs';

const PORT = 3911;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'battlemap-test-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const serverEntry = path.resolve(
  process.env.SERVER_ENTRY ?? path.join(repoRoot, 'apps/server/dist/main.js'),
);
const BASE = `http://127.0.0.1:${PORT}`;
let server;
// Set once the test person has opened their invite link (D20).
let cookie = '';
let WebSocket = RawWebSocket;

function startServer() {
  server = spawn('node', [serverEntry], {
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      DATA_DIR: dataDir,
      SAVE_DEBOUNCE_MS: '100',
      // Fast heartbeat, so a revoked person is noticed quickly.
      PING_INTERVAL_MS: '300',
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
function client(WebSocketClass = WebSocket) {
  const doc = new Y.Doc();
  const provider = new WebsocketProvider(`ws://127.0.0.1:${PORT}/yjs`, 'test-room', doc, {
    WebSocketPolyfill: WebSocketClass,
    disableBc: true,
    maxBackoffTime: 500,
  });
  return { doc, provider, tokens: doc.getMap('tokens') };
}
async function waitFor(check, label, timeout = 5000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeout) throw new Error(`Timed out: ${label}`);
    await sleep(25);
  }
  console.log(`  ✓ ${label}`);
}

/** Resolves with the HTTP status a WebSocket upgrade was refused with, or 101 if it opened. */
function upgradeStatus(WebSocketClass, options = {}) {
  return new Promise((resolve) => {
    const ws = new WebSocketClass(`ws://127.0.0.1:${PORT}/yjs/test-room`, options);
    ws.on('open', () => (ws.close(), resolve(101)));
    ws.on('unexpected-response', (_req, res) => resolve(res.statusCode));
    ws.on('error', () => resolve(0));
  });
}

async function gateTests() {
  const page = await fetch(`${BASE}/r/some-room`);
  if (page.status !== 401 || !(await page.text()).includes('private')) {
    throw new Error(`stranger got the app: ${page.status}`);
  }
  console.log('  ✓ stranger sees the private page');
  for (const url of ['/api/rooms/test-room', '/api/me', '/uploads/test-room/x.png', '/main.js']) {
    const status = (await fetch(`${BASE}${url}`)).status;
    if (status !== 401) throw new Error(`stranger got ${url}: ${status}`);
  }
  console.log('  ✓ stranger gets no API, pictures or app files');
  if ((await upgradeStatus(RawWebSocket)) !== 401) throw new Error('stranger got a WebSocket');
  console.log('  ✓ stranger gets no live connection');
  const bad = await fetch(`${BASE}/join?k=not-a-real-link`, { redirect: 'manual' });
  if (bad.status !== 404 || bad.headers.get('set-cookie')) throw new Error('bad link accepted');
  console.log('  ✓ invalid invite link refused');
  const fake = await fetch(`${BASE}/`, { headers: { cookie: 'bm_session=made-up' } });
  if (fake.status !== 401) throw new Error('made-up cookie accepted');
  console.log('  ✓ made-up cookie refused');

  ({ cookie } = await inviteAndJoin(serverEntry, dataDir, BASE, 'Tester'));
  WebSocket = webSocketWithCookie(RawWebSocket, cookie);
  console.log('  ✓ invite link opens a session');
  const me = await (await fetch(`${BASE}/api/me`, { headers: { cookie } })).json();
  if (me.person?.name !== 'Tester') throw new Error(`/api/me: ${JSON.stringify(me)}`);
  console.log('  ✓ /api/me knows who it is');
  if ((await upgradeStatus(WebSocket, { origin: 'https://evil.example' })) !== 403) {
    throw new Error('WebSocket from another site accepted');
  }
  console.log('  ✓ WebSocket from another site refused');
  const headers = (await fetch(`${BASE}/`, { headers: { cookie } })).headers;
  if (!headers.get('content-security-policy')?.includes("frame-ancestors 'none'")) {
    throw new Error('security headers missing');
  }
  console.log('  ✓ security headers sent');
}

/** The rooms a person opened are listed for all their devices, and can be removed (D20). */
async function roomListTest() {
  const roomsOf = async () =>
    (await (await fetch(`${BASE}/api/me/rooms`, { headers: { cookie } })).json()).rooms.map(
      (r) => r.roomId,
    );
  if (!(await roomsOf()).includes('test-room'))
    throw new Error('opened room not in the person’s list');
  console.log('  ✓ opened room is in the person’s room list');
  const del = await fetch(`${BASE}/api/me/rooms/test-room`, {
    method: 'DELETE',
    headers: { cookie, origin: BASE },
  });
  if (del.status !== 204 || (await roomsOf()).includes('test-room')) {
    throw new Error(`room not removed from the list: ${del.status}`);
  }
  console.log('  ✓ room removed from the list');

  // GM follows the person to their other devices (D20).
  const gm = (body) =>
    fetch(`${BASE}/api/rooms/gm-room/gm`, {
      method: 'POST',
      headers: { cookie, origin: BASE, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const gmFlag = async () =>
    (await (await fetch(`${BASE}/api/me/rooms`, { headers: { cookie } })).json()).rooms.find(
      (r) => r.roomId === 'gm-room',
    )?.gm;
  if ((await gm({ action: 'claim', password: 'secret' })).status !== 200 || !(await gmFlag())) {
    throw new Error('GM not remembered for the person');
  }
  if ((await gm({ action: 'leave' })).status !== 200 || (await gmFlag())) {
    throw new Error('leaving GM not remembered for the person');
  }
  console.log('  ✓ GM is remembered for the person, and leaving it too');
}

/** A revoked person is thrown out of open rooms; others stay. */
async function revokeTest() {
  const bo = await inviteAndJoin(serverEntry, dataDir, BASE, 'Bo');
  const boClient = client(webSocketWithCookie(RawWebSocket, bo.cookie));
  const stays = client();
  await waitFor(() => boClient.provider.synced && stays.provider.synced, 'Bo connected');
  let closeCode = 0;
  boClient.provider.on('connection-close', (event) => (closeCode ||= event?.code ?? -1));
  authCommand(serverEntry, dataDir, 'revoke', 'Bo');
  await waitFor(() => closeCode === 4401, 'revoked person is disconnected (4401)');
  boClient.provider.destroy();
  await sleep(500);
  if (!stays.provider.wsconnected) throw new Error('others were disconnected too');
  console.log('  ✓ others stay connected');
  stays.provider.destroy();
  await roomListTest();
  const after = await fetch(`${BASE}/join?k=${bo.token}`, { redirect: 'manual' });
  if (after.status !== 404) throw new Error('revoked link still works');
  console.log('  ✓ revoked link refused');
}

try {
  await startServer();
  await gateTests();
  await revokeTest();
  const res = await fetch(`http://127.0.0.1:${PORT}/r/some-room`, { headers: { cookie } });
  console.log(
    `  ✓ SPA route answers ${res.status} (${(await res.text()).includes('<app-root') ? 'index.html' : 'other'})`,
  );
  const health = await fetch(`http://127.0.0.1:${PORT}/healthz`);
  await waitFor(() => health.ok, 'health check');

  const a = client();
  const b = client();
  await waitFor(() => a.provider.synced && b.provider.synced, 'both clients synced');

  a.tokens.set('t1', { id: 't1', col: 1, row: 1, size: 1, label: 'AN', color: '#e4572e' });
  await waitFor(() => b.tokens.get('t1')?.col === 1, 'B sees token created by A');

  b.provider.awareness.setLocalStateField('user', { id: 'b', name: 'Bo', color: '#000' });
  await waitFor(
    () => [...a.provider.awareness.getStates().values()].some((s) => s.user?.name === 'Bo'),
    'A sees B in awareness',
  );

  // Server restart: state must persist, clients must reconnect by themselves.
  await stopServer();
  await waitFor(
    () => !a.provider.wsconnected && !b.provider.wsconnected,
    'clients noticed server shutdown',
  );
  // Offline edit while the server is down.
  a.tokens.set('t1', { ...a.tokens.get('t1'), col: 5, row: 3 });
  await startServer();
  await waitFor(
    () => a.provider.wsconnected && b.provider.wsconnected,
    'clients reconnected automatically',
    10000,
  );
  await waitFor(
    () => b.tokens.get('t1')?.col === 5,
    'offline edit from A reached B after reconnect',
  );

  // A brand-new client after everyone left gets the persisted state from disk.
  a.provider.destroy();
  b.provider.destroy();
  await stopServer();
  await startServer();
  const c = client();
  await waitFor(
    () => c.provider.synced && c.tokens.get('t1')?.col === 5 && c.tokens.get('t1')?.row === 3,
    'state persisted across full restart',
  );
  c.provider.destroy();

  // Room name check used when creating a room.
  const status = async (id) =>
    (
      await (
        await fetch(`http://127.0.0.1:${PORT}/api/rooms/${id}`, { headers: { cookie } })
      ).json()
    ).exists;
  if (!(await status('test-room'))) throw new Error('test-room should exist');
  console.log('  ✓ existing room name reported as taken');
  if (await status('brave-owlbear-1234')) throw new Error('unused room should be free');
  console.log('  ✓ unused room name reported as free');

  // Invalid room ids are rejected.
  const bad = new WebSocket(`ws://127.0.0.1:${PORT}/yjs/..%2Fetc`);
  await new Promise((r) => bad.on('error', r).on('unexpected-response', r));
  bad.on('error', () => undefined);
  console.log('  ✓ invalid room id rejected');

  console.log('All sync smoke tests passed.');
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  if (server && server.exitCode === null) await stopServer();
  fs.rmSync(dataDir, { recursive: true, force: true });
  process.exit();
}
