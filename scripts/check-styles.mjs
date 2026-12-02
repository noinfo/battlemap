// Style guardrail (T6.3, D18): component styles may only use theme tokens – no colour literals
// and no font families outside the theme folders. Checks every .scss under apps/client/src
// (except themes/ and styles/fixed.css) and the inline `styles:` of every component.
//
//   npm run check:styles
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from './themes-lib.mjs';

const srcDir = path.join(repoRoot, 'apps/client/src');
const ALLOWED_FILES = [path.join(srcDir, 'styles/fixed.css')];

const NAMED_COLOURS =
  'white|black|red|green|blue|yellow|orange|purple|pink|gray|grey|silver|gold|navy|teal|lime|cyan|magenta|maroon|olive|aqua|fuchsia|brown|beige|ivory|khaki|crimson|indigo|violet|coral|salmon|tomato|wheat|tan';
const RULES = [
  { re: /#[0-9a-f]{3,8}\b/gi, why: 'colour literal – use a theme token (var(--…))' },
  {
    re: /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/gi,
    why: 'colour function – use a theme token',
  },
  {
    re: new RegExp(`(?<![-\\w])(?:${NAMED_COLOURS})(?![-\\w])`, 'gi'),
    why: 'named colour – use a theme token',
    // Only in property values, not selectors or comments.
    valueOnly: true,
  },
  {
    re: /font-family\s*:(?!\s*(?:var\(|inherit\b|initial\b|unset\b))/gi,
    why: 'font family – use var(--font-ui), var(--font-heading) or var(--font-label)',
  },
];

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (full !== path.join(srcDir, 'themes')) walk(full, out);
    } else if (/\.(scss|css|ts)$/.test(entry.name) && !entry.name.endsWith('.spec.ts')) {
      out.push(full);
    }
  }
  return out;
}

/** Style text of a file with its line offset: the whole file, or the inline `styles:` blocks. */
function styleBlocks(file, text) {
  if (!file.endsWith('.ts')) return [{ text, line: 1 }];
  const blocks = [];
  for (const m of text.matchAll(/styles:\s*`([\s\S]*?)`/g)) {
    blocks.push({ text: m[1], line: text.slice(0, m.index).split('\n').length });
  }
  return blocks;
}

const stripComments = (s) =>
  s
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, (c) => ' '.repeat(c.length));

const problems = [];
for (const file of walk(srcDir)) {
  if (ALLOWED_FILES.includes(file)) continue;
  const text = fs.readFileSync(file, 'utf8');
  for (const block of styleBlocks(file, text)) {
    const lines = stripComments(block.text).split('\n');
    lines.forEach((line, i) => {
      for (const rule of RULES) {
        let scope = line;
        if (rule.valueOnly) {
          // Only declaration values ("prop: value"), never selectors like "a:hover {".
          const decls = line.slice(line.lastIndexOf('{') + 1).split(';');
          scope = decls
            .filter((d) => /^\s*[-a-z]+\s*:/i.test(d))
            .map((d) => d.slice(d.indexOf(':') + 1))
            .join(';');
          if (!scope) continue;
        }
        rule.re.lastIndex = 0;
        if (rule.re.test(scope)) {
          problems.push(
            `${path.relative(repoRoot, file)}:${block.line + i}: ${rule.why}\n    ${line.trim()}`,
          );
        }
      }
    });
  }
}

if (problems.length) {
  console.error(`Style check failed – ${problems.length} problem(s):\n`);
  console.error(problems.join('\n'));
  console.error('\nColours and fonts belong in the theme folders (apps/client/src/themes, D18).');
  process.exit(1);
}
console.log('Style check passed: component styles use theme tokens only.');
