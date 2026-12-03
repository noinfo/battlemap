import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { DocStore } from './doc-store.js';
import { Room } from './room.js';

test('a room whose save fails stays in memory until a save succeeds', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let failSaves = true;
    const saved: Uint8Array[] = [];
    const store = {
      load: () => undefined,
      save: async (_id: string, state: Uint8Array) => {
        if (failSaves) throw new Error('disk full');
        saved.push(state);
      },
    } as unknown as DocStore;
    let unloaded = 0;
    const room = new Room('test-room', {
      store,
      saveDebounceMs: 1000,
      saveMaxWaitMs: 5000,
      onUnload: () => unloaded++,
    });
    const unloadIfIdle = () =>
      (room as unknown as { unloadIfIdle(): Promise<void> }).unloadIfIdle();

    room.doc.getMap('tokens').set('t1', { id: 't1' });
    await unloadIfIdle();
    assert.equal(unloaded, 0, 'not unloaded while the change is unsaved');
    assert.equal(saved.length, 0);

    failSaves = false;
    await unloadIfIdle();
    assert.equal(saved.length, 1, 'change saved on retry');
    assert.equal(unloaded, 1, 'unloaded once saved');
  } finally {
    mock.timers.reset();
  }
});
