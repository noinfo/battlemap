import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Token } from './model.js';
import { pictureChoices } from './pictures.js';

const token = (image: string, ownerId?: string): Token => ({
  id: image,
  col: 0,
  row: 0,
  size: 1,
  label: 'X',
  color: '#fff',
  image,
  ownerId,
});

const pictures: [string, unknown][] = [
  ['/a-old', { by: 'ann', at: 1 }],
  ['/bo', { by: 'bo', at: 2 }],
  ['/gm-wolf', { by: 'gm', gm: true, at: 3 }],
  ['/a-new', { by: 'ann', at: 4 }],
  ['/gm-for-bo', { by: 'gm', gm: true, at: 5 }],
  ['/broken', 'nonsense'],
];
const tokens = [token('/gm-for-bo', 'bo'), token('/legacy-enemy'), token('/legacy-ann', 'ann')];

test('pictureChoices: own pictures first, newest first; players never get the GM’s', () => {
  assert.deepEqual(pictureChoices(pictures, tokens, 'ann', false), {
    mine: ['/a-new', '/a-old', '/legacy-ann'],
    others: ['/bo'],
  });
});

test('pictureChoices: a GM picture on your own token is yours to reuse', () => {
  assert.deepEqual(pictureChoices(pictures, tokens, 'bo', false), {
    mine: ['/gm-for-bo', '/bo'],
    others: ['/a-new', '/a-old', '/legacy-ann'],
  });
});

test('pictureChoices: the GM gets everything', () => {
  assert.deepEqual(pictureChoices(pictures, tokens, 'gm', true), {
    mine: ['/gm-for-bo', '/gm-wolf'],
    others: ['/a-new', '/bo', '/a-old', '/legacy-enemy', '/legacy-ann'],
  });
});
