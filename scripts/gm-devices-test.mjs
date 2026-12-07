// GM follows the person to all their open devices, both ways (D20), in real browsers.
// Usage: npm run build && npm run test:gm-devices
// Needs a Chrome or Chromium: set CHROME_PATH, otherwise common install paths are tried.
// Starts its own server (built `apps/server/dist/main.js`) with the invite gate and a throw-away data folder.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { authCommand } from './test-invite.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serverEntry = path.join(repoRoot, 'apps/server/dist/main.js');
const chromePath =
  process.env.CHROME_PATH ??
  [
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((p) => fs.existsSync(p));
if (!chromePath) throw new Error('No Chrome found – set CHROME_PATH.');

const PORT = 3913;
const BASE = `http://127.0.0.1:${PORT}`;
const ROOM = `${BASE}/r/gm-devices`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'battlemap-gm-devices-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn('node', [serverEntry], {
  env: {
    ...process.env,
    PORT: String(PORT),
    HOST: '127.0.0.1',
    DATA_DIR: dataDir,
    PUBLIC_URL: BASE,
  },
  stdio: ['ignore', 'pipe', 'inherit'],
});
await new Promise((r) =>
  server.stdout.on('data', (d) => d.toString().includes('listening') && r()),
);
const browser = await puppeteer.launch({
  executablePath: chromePath,
  headless: true,
  defaultViewport: { width: 1200, height: 800 },
});

const buttons = (page) =>
  page.$$eval('button', (all) => all.map((b) => b.textContent.trim().replace(/\s+/g, ' ')));
const click = (page, text) =>
  page.evaluate(
    (text) =>
      [...document.querySelectorAll('button')].find((b) => b.textContent.includes(text))?.click(),
    text,
  );
const isGm = async (page) => (await buttons(page)).includes('Fog');
async function expectGm(page, want, label, timeout = 5000) {
  const start = Date.now();
  while ((await isGm(page)) !== want) {
    if (Date.now() - start > timeout) throw new Error(`Timed out: ${label}`);
    await sleep(100);
  }
  console.log(`  ✓ ${label}`);
}
async function logIn(page) {
  await click(page, 'GM login');
  await page.waitForSelector('#gm-password');
  await page.type('#gm-password', 'secret123');
  await page.keyboard.press('Enter');
}
async function stop(page) {
  await click(page, 'You’re GM');
  await page.waitForFunction(() =>
    [...document.querySelectorAll('button')].some((b) => b.textContent.includes('Stop being GM')),
  );
  await click(page, 'Stop being GM');
}

try {
  const token = authCommand(serverEntry, dataDir, 'add', 'Fabian').match(/\?k=([\w-]+)/)[1];
  // Two devices of one person: each opens the invite link once, then the room.
  const device = async () => {
    const page = await (await browser.createBrowserContext()).newPage();
    await page.goto(`${BASE}/join?k=${token}`);
    await page.goto(ROOM);
    return page;
  };
  const a = await device();
  await a.waitForSelector('#player-name');
  await click(a, 'Join');
  await a.waitForSelector('ul.players');
  let b = await device();
  await b.waitForSelector('ul.players');

  await logIn(a);
  await expectGm(a, true, 'device A is GM after logging in');
  await expectGm(b, true, 'device B, already open, becomes GM too');

  await stop(a);
  await expectGm(a, false, 'device A stopped being GM');
  await expectGm(b, false, 'device B, already open, stops too');

  // B logs in, is closed, A stops: B must not come back as GM when reopened.
  await logIn(b);
  await expectGm(a, true, 'device A follows device B logging in');
  const context = b.browserContext();
  await b.close();
  await stop(a);
  await expectGm(a, false, 'device A stopped again');
  b = await context.newPage();
  await b.goto(ROOM);
  await b.waitForSelector('ul.players');
  await sleep(1000);
  if (await isGm(b)) throw new Error('reopened device B came back as GM');
  console.log('  ✓ reopened device B is not GM');

  // Stopping while the server can't be reached: stays GM and says so.
  await logIn(a);
  await expectGm(a, true, 'device A is GM again');
  await a.setRequestInterception(true);
  a.on('request', (req) =>
    req.method() === 'POST' && req.url().endsWith('/gm') ? req.abort() : req.continue(),
  );
  await stop(a);
  await a.waitForSelector('app-gm-dialog .error');
  await sleep(500);
  if (!(await isGm(a))) throw new Error('GM dropped although the server never heard of it');
  console.log('  ✓ stopping offline keeps GM and shows an error');

  console.log('All GM device tests passed.');
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await browser.close();
  const exited = new Promise((r) => server.once('exit', r));
  server.kill();
  await exited; // it saves on shutdown
  fs.rmSync(dataDir, { recursive: true, force: true });
}
