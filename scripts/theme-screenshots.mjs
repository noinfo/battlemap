// Screenshots of the main screens in every theme, for reviewing looks by eye (T6.6).
//
//   npm run build && npm run screenshots:themes                  → all themes into ./theme-screenshots
//   node scripts/theme-screenshots.mjs --themes paper-light,fantasy-dark --out /tmp/shots
//
// Needs a Chrome or Chromium: set CHROME_PATH, otherwise common install paths are tried.
// Starts its own server (built `apps/server/dist/main.js`) on a free port with a throw-away data folder.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import puppeteer from 'puppeteer-core';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(repoRoot, 'apps/client/package.json'));
const Y = require('yjs');
const { WebsocketProvider } = require('y-websocket');
const WebSocket = require('ws');

const args = process.argv.slice(2);
const arg = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const outDir = path.resolve(arg('out') ?? path.join(repoRoot, 'theme-screenshots'));
const themesDir = path.join(repoRoot, 'apps/client/src/themes');
const allThemes = fs.existsSync(themesDir)
  ? fs
      .readdirSync(themesDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && fs.existsSync(path.join(themesDir, d.name, 'theme.json')))
      .map((d) => d.name)
  : ['default'];
const themes = arg('themes')?.split(',') ?? allThemes;
const onlyScreens = arg('screens')?.split(',');

const chromePath =
  process.env.CHROME_PATH ??
  [
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((p) => fs.existsSync(p));
if (!chromePath) throw new Error('No Chrome found – set CHROME_PATH.');

const PORT = 3912;
const BASE = `http://127.0.0.1:${PORT}`;
const ROOM = 'theme-check';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const GM = { id: 'p-mara', name: 'Mara', color: '#e4572e' };
const PLAYER = { id: 'p-kira', name: 'Kira', color: '#1e63c4' };

async function startServer() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'battlemap-shots-'));
  const server = spawn(process.execPath, [path.join(repoRoot, 'apps/server/dist/main.js')], {
    // AUTH=off: this script reviews the looks, the invite gate is tested in sync-smoke-test.
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, AUTH: 'off' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${BASE}/healthz`)).ok) return server;
    } catch {
      /* not up yet */
    }
    await sleep(100);
  }
  server.kill();
  throw new Error('Server did not start');
}

/** A small battle in progress: fog with a revealed room, tokens, drawings, initiative. */
async function seedRoom() {
  const doc = new Y.Doc();
  const provider = new WebsocketProvider(`ws://127.0.0.1:${PORT}/yjs`, ROOM, doc, {
    WebSocketPolyfill: WebSocket,
    disableBc: true,
  });
  await new Promise((r) => provider.on('sync', (synced) => synced && r()));
  doc.transact(() => {
    doc.getMap('players').set(GM.id, GM);
    doc.getMap('players').set(PLAYER.id, PLAYER);
    doc.getMap('scenes').set('main', {
      id: 'main',
      name: 'Goblin Warren',
      grid: { cols: 22, rows: 14 },
      fog: true,
      createdAt: 1,
    });
    doc
      .getMap('scenes')
      .set('s2', { id: 's2', name: 'Throne room', grid: { cols: 16, rows: 12 }, createdAt: 2 });
    const fog = doc.getMap('fog');
    fog.set('f1', {
      id: 'f1',
      sceneId: 'main',
      mode: 'reveal',
      shape: 'rect',
      points: [50, 100, 550, 600],
      width: 0,
      createdAt: 3,
    });
    fog.set('f2', {
      id: 'f2',
      sceneId: 'main',
      mode: 'reveal',
      shape: 'free',
      points: [550, 350, 800, 450, 1100, 650],
      width: 120,
      createdAt: 4,
    });
    const tokens = doc.getMap('tokens');
    const token = (id, col, row, label, color, extra = {}) =>
      tokens.set(id, { id, col, row, size: 1, label, color, showNamePlate: true, ...extra });
    token('kira', 3, 3, 'KI', '#1e63c4', { name: 'Kira', ownerId: PLAYER.id });
    token('thorne', 4, 5, 'TH', '#2e9e44', { name: 'Thorne' });
    token('g1', 10, 5, 'G1', '#8d3b3b', { name: 'Goblin 1' });
    token('g2', 12, 6, 'G2', '#8d3b3b', { name: 'Goblin 2' });
    tokens.set('ogre', {
      id: 'ogre',
      col: 15,
      row: 8,
      size: 2,
      label: 'O',
      color: '#d32f2f',
      name: 'Ogre',
      showNamePlate: true,
    });
    const strokes = doc.getMap('strokes');
    strokes.set('a', {
      id: 'a',
      shape: 'line',
      points: [225, 175, 475, 175],
      color: '#1e63c4',
      width: 6,
      authorId: PLAYER.id,
      createdAt: 5,
    });
    strokes.set('b', {
      id: 'b',
      shape: 'ellipse',
      points: [575, 325, 675, 425],
      color: '#d32f2f',
      width: 6,
      authorId: GM.id,
      createdAt: 6,
    });
    strokes.set('c', {
      id: 'c',
      shape: 'text',
      points: [200, 500],
      text: 'Altar',
      fontSize: 24,
      color: '#e8a33d',
      authorId: GM.id,
      createdAt: 7,
    });
    const ini = doc.getMap('initiative');
    ini.set('entries', [
      { id: 'i1', tokenId: 'kira' },
      { id: 'i2', tokenId: 'g1' },
      { id: 'i3', tokenId: 'thorne' },
      { id: 'i4', tokenId: 'ogre' },
      { id: 'i5', label: 'Lair action' },
    ]);
    ini.set('currentId', 'i2');
    ini.set('round', 2);
  });
  await sleep(500);
  provider.destroy();
}

async function openPage(browser, theme, who, { gm = false, phone = false } = {}) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  if (phone) {
    await page.emulate({
      viewport: { width: 390, height: 780, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    });
  } else {
    await page.setViewport({ width: 1280, height: 800 });
  }
  await page.evaluateOnNewDocument(
    (room, who, gm, theme) => {
      localStorage.setItem('battlemap:theme', theme);
      localStorage.setItem('battlemap:recent-rooms', JSON.stringify([room]));
      if (who) localStorage.setItem('battlemap:identity:' + room, JSON.stringify(who));
      if (gm) localStorage.setItem('battlemap:gm:' + room, '1');
    },
    ROOM,
    who,
    gm,
    theme,
  );
  page.on('pageerror', (e) => console.warn(`[${theme}] page error: ${e.message}`));
  return page;
}

async function clickButton(page, text, scope = 'body') {
  const handle = await page.evaluateHandle(
    (text, scope) =>
      [...document.querySelectorAll(`${scope} button`)].find((b) =>
        `${b.getAttribute('aria-label') ?? ''}|${b.textContent ?? ''}`.includes(text),
      ),
    text,
    scope,
  );
  const el = handle.asElement();
  if (!el) throw new Error(`No button "${text}"`);
  await el.click();
  await sleep(300);
}

async function boardPoint(page, col, row) {
  const o = await page.$eval('.board', (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y };
  });
  return { x: o.x + 36 + col * 50, y: o.y + 36 + row * 50 };
}

async function openRoom(page) {
  await page.goto(`${BASE}/r/${ROOM}`);
  await page.waitForSelector('.board canvas');
  await sleep(700);
}

/** Every screen: name → steps that leave the page in the state to photograph. */
const screens = {
  home: {
    async run(page) {
      await page.goto(`${BASE}/`);
      await sleep(500);
    },
  },
  join: {
    who: null,
    async run(page) {
      await page.goto(`${BASE}/r/${ROOM}`);
      await page.waitForSelector('form');
      await sleep(300);
    },
  },
  room: {
    gm: true,
    async run(page) {
      await openRoom(page);
    },
  },
  'draw-options': {
    gm: true,
    async run(page) {
      await openRoom(page);
      await clickButton(page, 'Draw', '.ui-toolbar--tools');
      await clickButton(page, 'Rectangle');
    },
  },
  'fog-options': {
    gm: true,
    async run(page) {
      await openRoom(page);
      await clickButton(page, 'Fog', '.ui-toolbar--tools');
    },
  },
  initiative: {
    gm: true,
    async run(page) {
      await openRoom(page);
      await page.click('.initiative-button');
      await sleep(400);
    },
  },
  'token-panel': {
    gm: true,
    async run(page) {
      await openRoom(page);
      const p = await boardPoint(page, 10.5, 5.5);
      await page.mouse.click(p.x, p.y);
      await sleep(500);
    },
  },
  scenes: {
    gm: true,
    async run(page) {
      await openRoom(page);
      await clickButton(page, 'Scenes', '.ui-toolbar--tools');
    },
  },
  'map-setup': {
    gm: true,
    async run(page) {
      await openRoom(page);
      await clickButton(page, 'Map setup', '.ui-toolbar--tools');
    },
  },
  'gm-dialog': {
    gm: true,
    async run(page) {
      await openRoom(page);
      await clickButton(page, 'GM', '.ui-toolbar--main');
    },
  },
  toast: {
    gm: true,
    async run(page) {
      await openRoom(page);
      await clickButton(page, 'Clear drawings', '.ui-toolbar--tools');
    },
  },
  'phone-room': {
    phone: true,
    who: PLAYER,
    async run(page) {
      await openRoom(page);
    },
  },
  'phone-token-panel': {
    phone: true,
    who: PLAYER,
    async run(page) {
      await openRoom(page);
      const p = await boardPoint(page, 3.5, 3.5);
      await page.touchscreen.tap(p.x, p.y);
      await sleep(600);
    },
  },
  'phone-initiative': {
    phone: true,
    who: PLAYER,
    async run(page) {
      await openRoom(page);
      await page.tap('.initiative-button');
      await sleep(500);
    },
  },
  'ui-gallery': {
    async run(page) {
      await page.goto(`${BASE}/ui`);
      await sleep(500);
    },
    fullPage: true,
  },
};

const server = await startServer();
const browser = await puppeteer.launch({
  executablePath: chromePath,
  headless: true,
  args: ['--no-sandbox'],
});
let failures = 0;
try {
  for (const theme of themes) {
    const dir = path.join(outDir, theme);
    fs.mkdirSync(dir, { recursive: true });
    for (const [name, screen] of Object.entries(screens)) {
      if (onlyScreens && !onlyScreens.includes(name)) continue;
      await seedRoom(); // fresh state for every screen (e.g. after "Clear drawings")
      const who = 'who' in screen ? screen.who : GM;
      const page = await openPage(browser, theme, who, screen);
      try {
        await screen.run(page);
        await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: !!screen.fullPage });
      } catch (e) {
        failures++;
        console.warn(`[${theme}] ${name}: ${e.message}`);
      }
      await page.browserContext().close();
    }
    console.log(`${theme}: ${path.relative(process.cwd(), dir)}`);
  }
} finally {
  await browser.close();
  server.kill();
}
// The sync client leaves timers behind; end explicitly.
process.exit(failures ? 1 : 0);
