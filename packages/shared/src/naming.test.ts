import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyLabel, nextCopyName, splitNumberedName } from './naming.js';

test('splitNumberedName', () => {
  assert.deepEqual(splitNumberedName('Goblin'), { base: 'Goblin', number: 0 });
  assert.deepEqual(splitNumberedName('Goblin 12'), { base: 'Goblin', number: 12 });
  assert.deepEqual(splitNumberedName('Goblin12'), { base: 'Goblin', number: 12 });
  assert.deepEqual(splitNumberedName('Giant Rat 3'), { base: 'Giant Rat', number: 3 });
  // A name that is only a number keeps it as the base.
  assert.deepEqual(splitNumberedName('42'), { base: '42', number: 0 });
});

test('nextCopyName counts up per base name', () => {
  assert.equal(nextCopyName('Rat', ['Rat']), 'Rat 1');
  assert.equal(nextCopyName('Rat', ['Rat', 'Rat 1']), 'Rat 2');
  assert.equal(nextCopyName('Rat 1', ['Rat', 'Rat 1', 'Rat 2']), 'Rat 3');
  assert.equal(nextCopyName('rat', ['Rat', 'Rat 4', 'Wolf 9']), 'rat 5');
  assert.equal(nextCopyName('Giant Rat', ['Giant Rat', 'Rat 3']), 'Giant Rat 1');
});

test('copyLabel', () => {
  assert.equal(copyLabel('RA', 'Rat 2'), 'R2');
  assert.equal(copyLabel('GO', 'Goblin 12'), 'G12');
  assert.equal(copyLabel('GO', 'Goblin 123'), 'GO');
  assert.equal(copyLabel('GO', 'Goblin'), 'GO');
});
