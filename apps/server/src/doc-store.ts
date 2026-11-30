import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

/**
 * Stores one binary Yjs update (the full document state) per room on disk.
 * Writes are atomic (temp file + rename), so a crash mid-write never corrupts a room.
 */
export class DocStore {
  private readonly roomsDir: string;

  constructor(dataDir: string) {
    this.roomsDir = path.join(dataDir, 'rooms');
    fs.mkdirSync(this.roomsDir, { recursive: true });
  }

  private file(roomId: string): string {
    // roomId is validated against ROOM_ID_PATTERN before it gets here.
    return path.join(this.roomsDir, `${roomId}.ydoc`);
  }

  /** Synchronous on purpose: rooms are loaded once on first join, and this avoids load races. */
  load(roomId: string): Uint8Array | undefined {
    try {
      return new Uint8Array(fs.readFileSync(this.file(roomId)));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw err;
    }
  }

  async save(roomId: string, state: Uint8Array): Promise<void> {
    const target = this.file(roomId);
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    await fsp.writeFile(tmp, state);
    await fsp.rename(tmp, target);
  }
}
