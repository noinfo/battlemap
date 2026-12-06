import { test } from 'node:test';
import assert from 'node:assert/strict';
import { columnLabel, formatCell } from './coords.js';

test('columnLabel', () => {
  assert.equal(columnLabel(0), 'A');
  assert.equal(columnLabel(25), 'Z');
  assert.equal(columnLabel(26), 'AA');
  assert.equal(columnLabel(51), 'AZ');
  assert.equal(columnLabel(52), 'BA');
});

test('formatCell', () => {
  assert.equal(formatCell({ col: 2, row: 6 }), 'C7');
});
