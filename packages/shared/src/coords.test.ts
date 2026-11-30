import { test } from 'node:test';
import assert from 'node:assert/strict';
import { columnIndex, columnLabel, formatCell, parseCell, parsePath } from './coords.js';

test('columnLabel / columnIndex round-trip', () => {
  assert.equal(columnLabel(0), 'A');
  assert.equal(columnLabel(25), 'Z');
  assert.equal(columnLabel(26), 'AA');
  assert.equal(columnLabel(51), 'AZ');
  assert.equal(columnLabel(52), 'BA');
  for (let i = 0; i < 1000; i++) {
    assert.equal(columnIndex(columnLabel(i)), i);
  }
});

test('columnIndex rejects invalid labels', () => {
  assert.equal(columnIndex(''), undefined);
  assert.equal(columnIndex('A1'), undefined);
});

test('formatCell / parseCell', () => {
  assert.equal(formatCell({ col: 2, row: 6 }), 'C7');
  assert.deepEqual(parseCell('C7'), { col: 2, row: 6 });
  assert.deepEqual(parseCell(' c 7 '), { col: 2, row: 6 });
  assert.equal(parseCell('C0'), undefined);
  assert.equal(parseCell('7C'), undefined);
});

test('parsePath accepts mixed separators and reports invalid parts', () => {
  const result = parsePath('C4 D5, e5 -> F6; x');
  assert.deepEqual(
    result.cells.map((c) => formatCell(c)),
    ['C4', 'D5', 'E5', 'F6'],
  );
  assert.deepEqual(result.invalid, ['x']);
});
