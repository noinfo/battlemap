import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { UploadStore } from './upload-store.js';

test('uploads are refused once the total upload space is used up', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'battlemap-uploads-'));
  try {
    const store = new UploadStore(dataDir, 10);
    assert.ok(await store.save('room-a', new Uint8Array(6).fill(1), 'png'));
    assert.equal(await store.save('room-b', new Uint8Array(6).fill(2), 'png'), undefined);
    // The same picture again needs no space (deduplicated).
    assert.ok(await store.save('room-a', new Uint8Array(6).fill(1), 'png'));
    // Files already on disk count after a restart.
    const restarted = new UploadStore(dataDir, 10);
    assert.equal(await restarted.save('room-c', new Uint8Array(6).fill(3), 'png'), undefined);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
