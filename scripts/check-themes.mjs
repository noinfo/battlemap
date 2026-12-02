// Theme check (T6.6, D18) – legibility first. For every theme folder:
//  - theme.json is complete (generate-themes validates it),
//  - theme.css only sets known tokens, never the fixed ones (styles/fixed.css),
//  - every rule is scoped to its own [data-theme='<id>'] (the default theme uses :root),
//  - no sizes, spacing or layout (font-size, padding, width …): looks change, sizes don't,
//  - all text/background and control pairs meet WCAG AA contrast (4.5:1 text, 3:1 UI).
// Missing tokens fall back to the default theme, exactly as in the browser.
//
//   npm run check:themes            → all themes, table of the weakest pairs
//   npm run check:themes -- --verbose
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_THEME, readThemes, readTokens, repoRoot } from './themes-lib.mjs';

const verbose = process.argv.includes('--verbose');

/** [foreground, background, minimum ratio, what it is] – backgrounds may be translucent. */
const PAIRS = [
  // Text (4.5:1)
  ['--text', '--app-bg', 4.5, 'text on the page'],
  ['--text', '--surface', 4.5, 'text on toolbars, panels, cards'],
  ['--text', '--surface-alt', 4.5, 'text on the options bar'],
  ['--text', '--surface-sunken', 4.5, 'text in list rows'],
  ['--text', '--surface-translucent', 4.5, 'notes over the map'],
  ['--text-muted', '--surface', 4.5, 'hints on panels'],
  ['--text-muted', '--app-bg', 4.5, 'hints on the page'],
  ['--text-muted', '--surface-alt', 4.5, 'hints on the options bar'],
  ['--text-muted', '--surface-sunken', 4.5, 'muted text in list rows'],
  ['--text-muted', '--field-bg', 4.5, 'placeholders in fields'],
  ['--text', '--field-bg', 4.5, 'text in fields'],
  ['--control-text', '--control-bg', 4.5, 'button labels'],
  ['--control-text', '--control-hover-bg', 4.5, 'button labels on hover'],
  ['--on-accent', '--accent', 4.5, 'primary button / chosen option'],
  ['--selected-text', '--selected-bg', 4.5, 'active tool, open panel'],
  ['--link', '--surface', 4.5, 'links on panels'],
  ['--link', '--app-bg', 4.5, 'links on the page'],
  ['--on-toolbar', '--toolbar-bg', 4.5, 'text on toolbars'],
  ['--on-toolbar-muted', '--toolbar-bg', 4.5, 'scene name, hint bar'],
  ['--highlight-text', '--highlight-bg', 4.5, 'GM badge, whose turn, warnings'],
  ['--success-text', '--success-bg', 4.5, 'connected, live'],
  ['--danger', '--surface', 4.5, 'danger buttons, errors'],
  ['--on-danger', '--danger', 4.5, 'cancel button on the map'],
  ['--on-info', '--info-bg', 4.5, 'preparing-a-scene banner'],
  ['--on-toast', '--toast-bg', 4.5, 'toast text'],
  ['--toast-action', '--toast-bg', 4.5, 'toast action'],
  ['--on-fog-ui', '--fog-ui-bg', 4.5, '"Under fog" button'],
  // Controls and states (3:1). "any": one of the listed pairs is enough – a button stands out
  // by its fill or by its border.
  ...['--surface', '--surface-alt', '--app-bg', '--toolbar-bg'].map((bg) => ({
    any: [
      ['--control-border', bg],
      ['--control-bg', bg],
    ],
    min: 3,
    what: `buttons stand out from ${bg}`,
  })),
  {
    any: [
      ['--control-border', '--surface'],
      ['--field-bg', '--surface'],
    ],
    min: 3,
    what: 'fields stand out from panels',
  },
  ...['--surface', '--surface-alt', '--toolbar-bg'].map((bg) => ({
    any: [
      ['--selected-bg', '--control-bg'],
      ['--selected-border', bg],
    ],
    min: 3,
    what: `pressed toggles differ from the others (${bg})`,
  })),
  ['--focus-ring-toolbar', '--toolbar-bg', 3, 'keyboard focus on toolbars'],
  ['--focus-ring', '--surface', 3, 'keyboard focus on panels'],
  ['--focus-ring', '--app-bg', 3, 'keyboard focus on the page'],
  ['--focus-ring', '--surface-alt', 3, 'keyboard focus on the options bar'],
  ['--accent', '--control-bg', 3, 'chosen vs. not chosen option'],
  ['--highlight-border', '--surface-sunken', 3, 'edge of the current turn'],
  ['--fog-ui-bg', '--surface-alt', 3, '"Under fog" pressed vs. the options bar'],
];
/** Disabled buttons stay readable: label at --disabled-opacity over the button. */
const DISABLED_MIN = 3;

/** Properties a theme may not set: sizes, spacing and layout stay the same in every look. */
const FORBIDDEN_PROPERTIES =
  /(?:^|[\s;{])(font-size|line-height|width|height|min-width|min-height|max-width|max-height|padding[-a-z]*|margin[-a-z]*|gap|row-gap|column-gap|position|top|left|right|bottom|inset|display|flex[-a-z]*|grid[-a-z]*|order|z-index|transform|zoom)\s*:/i;
/** Tokens that are sizes in disguise and must stay as they are. */
const LOCKED_TOKENS = ['--disabled-opacity'];

// ---- colour maths (WCAG 2.x) ----
function parseColour(value) {
  const v = value.trim().toLowerCase();
  let m = v.match(/^#([0-9a-f]{3,8})$/);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  m = v.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/);
  if (m) {
    const a =
      m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return { r: +m[1], g: +m[2], b: +m[3], a };
  }
  if (v === 'white') return { r: 255, g: 255, b: 255, a: 1 };
  if (v === 'black') return { r: 0, g: 0, b: 0, a: 1 };
  if (v === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  return undefined;
}
const over = (fg, bg) => ({
  r: fg.r * fg.a + bg.r * (1 - fg.a),
  g: fg.g * fg.a + bg.g * (1 - fg.a),
  b: fg.b * fg.a + bg.b * (1 - fg.a),
  a: 1,
});
const lum = ({ r, g, b }) => {
  const c = (x) => ((x /= 255) <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
};
const ratio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const hex = ({ r, g, b }) =>
  '#' + [r, g, b].map((x) => Math.round(x).toString(16).padStart(2, '0')).join('');

function resolve(tokens, name, seen = new Set()) {
  if (seen.has(name)) throw new Error(`token loop at ${name}`);
  seen.add(name);
  const raw = tokens[name];
  if (raw === undefined) return undefined;
  const ref = raw.match(/^var\((--[a-z0-9-]+)(?:\s*,\s*(.+))?\)$/i);
  if (ref) return resolve(tokens, ref[1], seen) ?? ref[2];
  return raw;
}

// ---- checks ----
const themes = readThemes();
const defaults = readTokens(themes.find((t) => t.id === DEFAULT_THEME).css);
const fixed = readTokens(
  fs.readFileSync(path.join(repoRoot, 'apps/client/src/styles/fixed.css'), 'utf8'),
);
let failed = 0;

for (const theme of themes) {
  const problems = [];
  const css = theme.css.replace(/\/\*[\s\S]*?\*\//g, '');
  const own = readTokens(css);

  for (const name of Object.keys(own)) {
    if (name in fixed)
      problems.push(`sets ${name}, which is fixed for every theme (styles/fixed.css)`);
    else if (!(name in defaults))
      problems.push(`sets unknown token ${name} (tokens are defined by ${DEFAULT_THEME})`);
    else if (theme.id !== DEFAULT_THEME && LOCKED_TOKENS.includes(name))
      problems.push(`may not change ${name}`);
  }

  // Scoping: every rule outside @font-face/@media/@supports must name this theme.
  if (theme.id !== DEFAULT_THEME) {
    for (const m of css.matchAll(/([^{};]+)\{/g)) {
      const selector = m[1].trim();
      if (
        /^@(font-face|media|supports|layer|keyframes)/.test(selector) ||
        /^(from|to|\d+%)/.test(selector)
      )
        continue;
      for (const part of selector.split(',')) {
        if (!new RegExp(`\\[data-theme=(['"])${theme.id}\\1\\]`).test(part)) {
          problems.push(`rule not scoped to [data-theme='${theme.id}']: "${part.trim()}"`);
        }
      }
    }
  }
  // Component hooks style shapes and decoration; every colour comes from a (checked) token.
  for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const selector = m[1].trim();
    if (
      selector === `:root[data-theme='${theme.id}']` ||
      selector === ':root' ||
      selector.startsWith('@font-face')
    )
      continue;
    if (/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(/i.test(m[2])) {
      problems.push(
        `"${selector}" uses a colour value – use tokens (var(--…)) outside the token block`,
      );
    }
  }
  const forbidden = css
    .replace(/@font-face\s*\{[^}]*\}/g, '') // font files may declare their own metrics
    .match(new RegExp(FORBIDDEN_PROPERTIES.source, 'gi'));
  if (forbidden)
    problems.push(
      `changes sizes or layout (${[...new Set(forbidden.map((f) => f.replace(/[\s;{:]/g, '')))].join(', ')}) – themes change looks only`,
    );

  // Contrast, on the merged token set (theme over default, like the browser does).
  const tokens = { ...defaults, ...own };
  const appBg = parseColour(resolve(tokens, '--app-bg') ?? '');
  const results = [];
  const colour = (name) => {
    const value = resolve(tokens, name);
    const c = value && parseColour(value);
    if (!c) throw new Error(`${theme.id}: ${name} is not a plain colour (${value})`);
    return c;
  };
  const measure = (fgName, bgName) => {
    let bg = colour(bgName);
    if (bg.a < 1) bg = over(bg, appBg); // translucent surfaces sit on the page / map
    const fg = over(colour(fgName), bg);
    return { pair: `${fgName} on ${bgName}`, value: ratio(fg, bg), fg: hex(fg), bg: hex(bg) };
  };
  for (const entry of PAIRS) {
    if (Array.isArray(entry)) {
      const [fgName, bgName, min, what] = entry;
      results.push({ ...measure(fgName, bgName), min, what });
    } else {
      const best = entry.any.map(([f, b]) => measure(f, b)).sort((a, b) => b.value - a.value)[0];
      results.push({
        ...best,
        pair: entry.any.map(([f, b]) => `${f}/${b}`).join(' or '),
        min: entry.min,
        what: entry.what,
      });
    }
  }
  {
    const bg = colour('--control-bg');
    const opacity = parseFloat(resolve(tokens, '--disabled-opacity'));
    const fg = over({ ...colour('--control-text'), a: opacity }, bg);
    results.push({
      pair: '--control-text (disabled) on --control-bg',
      what: 'disabled buttons',
      value: ratio(fg, bg),
      min: DISABLED_MIN,
      fg: hex(fg),
      bg: hex(bg),
    });
  }
  const failing = results.filter((r) => r.value < r.min);
  for (const r of failing) {
    problems.push(
      `contrast ${r.value.toFixed(2)}:1 < ${r.min}:1 – ${r.pair} (${r.what}; ${r.fg} on ${r.bg})`,
    );
  }

  const weakest = [...results]
    .sort((a, b) => a.value / a.min - b.value / b.min)
    .slice(0, verbose ? results.length : 3);
  console.log(
    `${problems.length ? '✗' : '✓'} ${theme.id} (${theme.meta.scheme})  weakest: ` +
      weakest.map((r) => `${r.pair.replace(/--/g, '')} ${r.value.toFixed(2)}`).join(' · '),
  );
  if (verbose) {
    for (const r of results) {
      console.log(
        `    ${r.value >= r.min ? ' ' : '✗'} ${r.value.toFixed(2).padStart(5)} ≥ ${r.min}  ${r.pair}  (${r.what})`,
      );
    }
  }
  for (const p of problems) console.log(`    ✗ ${p}`);
  if (problems.length) failed++;
}

if (failed) {
  console.error(
    `\nTheme check failed for ${failed} theme(s). A theme that fails is adjusted, never exempted (D18).`,
  );
  process.exit(1);
}
console.log(`\nTheme check passed: ${themes.length} theme(s), all pairs meet WCAG AA.`);
