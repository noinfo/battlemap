// Shared helpers for the theme scripts (registry generation, theme check). See D18.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const themesDir = path.join(repoRoot, 'apps/client/src/themes');
export const DEFAULT_THEME = 'paper-light';

/** All theme folders with their theme.json, sorted by `order`, then name. */
export function readThemes() {
  const themes = [];
  for (const entry of fs.readdirSync(themesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(themesDir, entry.name);
    const metaFile = path.join(dir, 'theme.json');
    const cssFile = path.join(dir, 'theme.css');
    if (!fs.existsSync(metaFile) || !fs.existsSync(cssFile)) {
      throw new Error(`Theme folder "${entry.name}" needs a theme.json and a theme.css.`);
    }
    if (!/^[a-z0-9-]{1,40}$/.test(entry.name)) {
      throw new Error(
        `Theme folder "${entry.name}": use lowercase letters, digits and dashes only.`,
      );
    }
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    for (const key of ['name', 'description', 'scheme', 'preview']) {
      if (!(key in meta)) throw new Error(`Theme "${entry.name}": theme.json lacks "${key}".`);
    }
    if (!['light', 'dark'].includes(meta.scheme)) {
      throw new Error(`Theme "${entry.name}": "scheme" must be "light" or "dark".`);
    }
    themes.push({ id: entry.name, dir, css: fs.readFileSync(cssFile, 'utf8'), meta });
  }
  if (!themes.some((t) => t.id === DEFAULT_THEME))
    throw new Error(`The default theme "${DEFAULT_THEME}" is missing.`);
  return themes.sort(
    (a, b) => (a.meta.order ?? 99) - (b.meta.order ?? 99) || a.meta.name.localeCompare(b.meta.name),
  );
}

/** Custom properties declared in a CSS text (last one wins), e.g. { '--text': '#222222' }. */
export function readTokens(css) {
  const tokens = {};
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of withoutComments.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi))
    tokens[m[1]] = m[2].trim();
  return tokens;
}
