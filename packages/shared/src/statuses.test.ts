import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanStatuses, statusPillText, statusSuggestions } from './statuses.js';

test('cleanStatuses trims, cuts, drops duplicates and limits the count', () => {
  assert.deepEqual(cleanStatuses(['  Prone ', 'prone', '', '   ', 42, 'Very   slow']), [
    'Prone',
    'Very slow',
  ]);
  assert.deepEqual(cleanStatuses(['x'.repeat(30)]), ['x'.repeat(24)]);
  assert.deepEqual(cleanStatuses(['a', 'b', 'c', 'd', 'e', 'f']), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(cleanStatuses('Prone'), []);
  assert.deepEqual(cleanStatuses(undefined), []);
});

test('statusSuggestions: room statuses by use, then common ones, without the token’s own', () => {
  const room = [['Hasted'], ['Blessed', 'hasted'], undefined, ['Prone']];
  assert.deepEqual(statusSuggestions(room, ['blessed']), [
    'Hasted',
    'Prone',
    'Unconscious',
    'Flying',
    'Invisible',
    'Concentrating',
  ]);
});

test('statusPillText', () => {
  assert.equal(statusPillText([]), '');
  assert.equal(statusPillText(['Prone']), 'Prone');
  assert.equal(statusPillText(['Prone', 'Blessed', 'Slow']), 'Prone +2');
});
