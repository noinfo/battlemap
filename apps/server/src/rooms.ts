import { DocStore } from './doc-store.js';
import { Room } from './room.js';

export class RoomRegistry {
  private readonly rooms = new Map<string, Room>();

  constructor(
    private readonly store: DocStore,
    private readonly timing: { saveDebounceMs: number; saveMaxWaitMs: number },
  ) {}

  get(roomId: string): Room {
    let room = this.rooms.get(roomId);
    if (!room) {
      room = new Room(roomId, {
        store: this.store,
        ...this.timing,
        onUnload: (r) => {
          if (this.rooms.get(r.id) === r) this.rooms.delete(r.id);
        },
      });
      this.rooms.set(roomId, room);
    }
    return room;
  }

  /** Whether the room is open right now (it may not be saved to disk yet). */
  has(roomId: string): boolean {
    return this.rooms.has(roomId);
  }

  /** Writes every loaded room to disk (used on shutdown). */
  async flushAll(): Promise<void> {
    await Promise.all([...this.rooms.values()].map((room) => room.flush()));
  }
}
