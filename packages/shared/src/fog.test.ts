import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fogChecker,
  fogMarkContains,
  sanitizeFogMark,
  sortFogMarks,
  tokenRevealed,
  type FogMark,
} from './fog.js';

let n = 0;
function mark(m: Omit<FogMark, 'id' | 'createdAt' | 'width'> & { width?: number }): FogMark {
  n++;
  return { id: `m${n}`, createdAt: n, width: 50, ...m };
}

test('without marks everything is covered', () => {
  assert.equal(fogChecker([])(10, 10), true);
});

test('rectangle reveals its inside', () => {
  const covered = fogChecker([mark({ mode: 'reveal', shape: 'rect', points: [100, 0, 0, 100] })]);
  assert.equal(covered(50, 50), false);
  assert.equal(covered(150, 50), true);
});

test('circle reveals within its radius', () => {
  const covered = fogChecker([mark({ mode: 'reveal', shape: 'ellipse', points: [0, 0, 30, 40] })]);
  assert.equal(covered(0, 49), false);
  assert.equal(covered(0, 51), true);
});

test('brush reveals along the stroke with half its width', () => {
  const brush = mark({ mode: 'reveal', shape: 'free', points: [0, 0, 100, 0], width: 20 });
  assert.equal(fogMarkContains(brush, 50, 9), true);
  assert.equal(fogMarkContains(brush, 50, 11), false);
  assert.equal(fogMarkContains(brush, 105, 0), true);
  const dot = mark({ mode: 'reveal', shape: 'free', points: [0, 0], width: 20 });
  assert.equal(fogMarkContains(dot, 0, 9), true);
});

test('later marks win: hide after reveal covers again', () => {
  const covered = fogChecker([
    mark({ mode: 'reveal', shape: 'rect', points: [0, 0, 200, 200] }),
    mark({ mode: 'hide', shape: 'rect', points: [0, 0, 100, 100] }),
  ]);
  assert.equal(covered(50, 50), true);
  assert.equal(covered(150, 150), false);
});

test('marks are applied oldest first', () => {
  const later = { id: 'a', createdAt: 2 };
  const earlier = { id: 'b', createdAt: 1 };
  assert.deepEqual(sortFogMarks([later, earlier]), [earlier, later]);
});

test('a token is visible if any part of it is revealed', () => {
  // Reveal only the left half of square A1.
  const covered = fogChecker([mark({ mode: 'reveal', shape: 'rect', points: [0, 0, 20, 50] })]);
  assert.equal(tokenRevealed({ col: 0, row: 0, size: 1 }, covered), true);
  assert.equal(tokenRevealed({ col: 1, row: 0, size: 1 }, covered), false);
  // A 2×2 token reaching into the revealed area is visible.
  const big = fogChecker([mark({ mode: 'reveal', shape: 'rect', points: [90, 90, 200, 200] })]);
  assert.equal(tokenRevealed({ col: 0, row: 0, size: 2 }, big), true);
});

test('broken marks are repaired or dropped', () => {
  assert.equal(sanitizeFogMark({ id: 'x', points: [1] }), undefined);
  assert.equal(sanitizeFogMark({ id: 'x', shape: 'rect', points: [1, 2] }), undefined);
  const repaired = sanitizeFogMark({ id: 'x', points: [1, 2, 3, 4] });
  assert.equal(repaired?.mode, 'reveal');
  assert.equal(repaired?.shape, 'free');
  assert.equal(repaired?.width, 50);
});
