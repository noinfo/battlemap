import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BACKGROUND_GRID_STYLE,
  DEFAULT_GRID_STYLE,
  DEFAULT_SCENE_ID,
  gridStyleOf,
  resolveActiveSceneId,
  resolveScenes,
  sanitizeScene,
  sceneOf,
} from './scenes.js';

test('old rooms: no stored scenes → one default scene with the old map size', () => {
  const scenes = resolveScenes([], { cols: 10, rows: 8 });
  assert.equal(scenes.length, 1);
  assert.equal(scenes[0]!.id, DEFAULT_SCENE_ID);
  assert.equal(scenes[0]!.name, 'Map 1');
  assert.deepEqual(scenes[0]!.grid, { cols: 10, rows: 8 });
  assert.equal(scenes[0]!.background, undefined);
});

test('old rooms without any grid setting get the default map size', () => {
  assert.deepEqual(resolveScenes([])[0]!.grid, { cols: 24, rows: 16 });
});

test('items without sceneId belong to the default scene', () => {
  assert.equal(sceneOf({}), DEFAULT_SCENE_ID);
  assert.equal(sceneOf({ sceneId: 'cave' }), 'cave');
});

test('stored scenes are sorted by creation and repaired', () => {
  const scenes = resolveScenes([
    { id: 'b', name: 'Cave', createdAt: 20, grid: { cols: 99, rows: 1 } },
    { id: 'a', name: '  ', createdAt: 10 },
  ]);
  assert.deepEqual(
    scenes.map((s) => s.id),
    ['a', 'b'],
  );
  assert.equal(scenes[0]!.name, 'Map 1'); // empty name repaired
  assert.deepEqual(scenes[1]!.grid, { cols: 40, rows: 2 }); // clamped
});

test('active scene falls back to the first scene', () => {
  const scenes = resolveScenes([
    { id: 'a', name: 'A', createdAt: 1 },
    { id: 'b', name: 'B', createdAt: 2 },
  ]);
  assert.equal(resolveActiveSceneId(scenes, 'b'), 'b');
  assert.equal(resolveActiveSceneId(scenes, 'deleted'), 'a');
  assert.equal(resolveActiveSceneId(scenes, undefined), 'a');
});

test('background is kept only when complete', () => {
  const ok = sanitizeScene({
    id: 'x',
    background: { url: '/u/a.webp', width: 100, height: 50, x: 5, y: 6, scale: 2 },
  });
  assert.deepEqual(ok.background, {
    url: '/u/a.webp',
    width: 100,
    height: 50,
    x: 5,
    y: 6,
    scale: 2,
  });
  const broken = sanitizeScene({
    id: 'y',
    background: { url: '/u/a.webp', width: 100, height: 50, x: 0, y: 0, scale: 0 },
  });
  assert.equal(broken.background, undefined);
});

test('grid style: default without picture, softer with picture, explicit wins', () => {
  assert.deepEqual(gridStyleOf(sanitizeScene({ id: 'a' })), DEFAULT_GRID_STYLE);
  const withBg = sanitizeScene({
    id: 'b',
    background: { url: 'u', width: 1, height: 1, x: 0, y: 0, scale: 1 },
  });
  assert.deepEqual(gridStyleOf(withBg), BACKGROUND_GRID_STYLE);
  const explicit = sanitizeScene({ id: 'c', gridStyle: { color: '#fff', opacity: 3 } });
  assert.deepEqual(gridStyleOf(explicit), { color: '#fff', opacity: 1 });
});

test('fog choice is kept: on, off, or not decided yet', () => {
  const base = { id: 'x', name: 'Cave', createdAt: 1 };
  assert.equal(sanitizeScene({ ...base, fog: true }).fog, true);
  assert.equal(sanitizeScene({ ...base, fog: false }).fog, false);
  assert.equal(sanitizeScene(base).fog, undefined);
});
