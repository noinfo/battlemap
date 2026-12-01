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
const WebSocket = require('ws');

const PORT = 3911;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'battlemap-test-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server;

function startServer() {
  server = spawn(
    'node',
    [path.resolve(process.env.SERVER_ENTRY ?? path.join(repoRoot, 'apps/server/dist/main.js'))],
    {
      env: {
        ...process.env,
        PORT: String(PORT),
        HOST: '127.0.0.1',
        DATA_DIR: dataDir,
        SAVE_DEBOUNCE_MS: '100',
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  );
  return new Promise((resolve) =>
    server.stdout.on('data', (d) => d.toString().includes('listening') && resolve()),
  );
}
async function stopServer() {
  const exited = new Promise((r) => server.once('exit', r));
  server.kill('SIGTERM');
  await exited;
}
function client() {
  const doc = new Y.Doc();
  const provider = new WebsocketProvider(`ws://127.0.0.1:${PORT}/yjs`, 'test-room', doc, {
    WebSocketPolyfill: WebSocket,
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

try {
  await startServer();
  const res = await fetch(`http://127.0.0.1:${PORT}/r/some-room`);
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
    (await (await fetch(`http://127.0.0.1:${PORT}/api/rooms/${id}`)).json()).exists;
  if (!(await status('test-room'))) throw new Error('test-room should exist');
  console.log('  ✓ existing room name reported as taken');
  if (await status('brave-owlbear-1234')) throw new Error('unused room should be free');
  console.log('  ✓ unused room name reported as free');

  // Invalid room ids are rejected.
  const bad = new WebSocket(`ws://127.0.0.1:${PORT}/yjs/..%2Fetc`);
  await new Promise((r) => bad.on('error', r).on('unexpected-response', r));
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
