import type { WebSocket } from 'ws';
import * as Y from 'yjs';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import type { DocStore } from './doc-store.js';

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;

/** Keep an empty room in memory a little while, so quick reconnects don't reload from disk. */
const UNLOAD_AFTER_IDLE_MS = 60_000;

export interface RoomOptions {
  store: DocStore;
  saveDebounceMs: number;
  saveMaxWaitMs: number;
  onUnload: (room: Room) => void;
}

/**
 * One shared Yjs document plus awareness, and the WebSocket connections attached to it.
 * Implements the y-websocket wire protocol (sync + awareness messages).
 */
export class Room {
  readonly doc = new Y.Doc();
  readonly awareness = new awarenessProtocol.Awareness(this.doc);
  /** Connection → awareness client ids it controls (removed when the connection closes). */
  private readonly conns = new Map<WebSocket, Set<number>>();

  private dirty = false;
  private saving: Promise<void> | undefined;
  private saveTimer: NodeJS.Timeout | undefined;
  private firstDirtyAt = 0;
  private unloadTimer: NodeJS.Timeout | undefined;

  constructor(
    readonly id: string,
    private readonly options: RoomOptions,
  ) {
    const stored = options.store.load(id);
    if (stored) Y.applyUpdate(this.doc, stored);

    // The server never has a presence of its own.
    this.awareness.setLocalState(null);

    this.doc.on('update', (update: Uint8Array) => {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      this.broadcast(encoding.toUint8Array(encoder));
      this.markDirty();
    });

    this.awareness.on(
      'update',
      (
        { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown,
      ) => {
        const conn = origin as WebSocket | null;
        const controlled = conn ? this.conns.get(conn) : undefined;
        if (controlled) {
          added.forEach((id) => controlled.add(id));
          removed.forEach((id) => controlled.delete(id));
        }
        const changed = [...added, ...updated, ...removed];
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
        encoding.writeVarUint8Array(
          encoder,
          awarenessProtocol.encodeAwarenessUpdate(this.awareness, changed),
        );
        this.broadcast(encoding.toUint8Array(encoder));
      },
    );
  }

  get connectionCount(): number {
    return this.conns.size;
  }

  addConnection(conn: WebSocket): void {
    clearTimeout(this.unloadTimer);
    this.unloadTimer = undefined;
    this.conns.set(conn, new Set());

    conn.binaryType = 'arraybuffer';
    conn.on('message', (data: ArrayBuffer | Buffer) => {
      const message = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data);
      this.handleMessage(conn, message);
    });
    conn.on('close', () => this.removeConnection(conn));
    conn.on('error', () => this.removeConnection(conn));

    // Start the sync handshake.
    const syncEncoder = encoding.createEncoder();
    encoding.writeVarUint(syncEncoder, MESSAGE_SYNC);
    syncProtocol.writeSyncStep1(syncEncoder, this.doc);
    this.send(conn, encoding.toUint8Array(syncEncoder));

    // Tell the newcomer who is already here.
    const states = this.awareness.getStates();
    if (states.size > 0) {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(
        encoder,
        awarenessProtocol.encodeAwarenessUpdate(this.awareness, [...states.keys()]),
      );
      this.send(conn, encoding.toUint8Array(encoder));
    }
  }

  private handleMessage(conn: WebSocket, message: Uint8Array): void {
    try {
      const decoder = decoding.createDecoder(message);
      const type = decoding.readVarUint(decoder);
      if (type === MESSAGE_SYNC) {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_SYNC);
        syncProtocol.readSyncMessage(decoder, encoder, this.doc, conn);
        // Only reply if there is more than the message type in the buffer.
        if (encoding.length(encoder) > 1) this.send(conn, encoding.toUint8Array(encoder));
      } else if (type === MESSAGE_AWARENESS) {
        awarenessProtocol.applyAwarenessUpdate(
          this.awareness,
          decoding.readVarUint8Array(decoder),
          conn,
        );
      }
    } catch (err) {
      console.error(`[room ${this.id}] failed to handle message`, err);
    }
  }

  private removeConnection(conn: WebSocket): void {
    const controlled = this.conns.get(conn);
    if (!controlled) return;
    this.conns.delete(conn);
    awarenessProtocol.removeAwarenessStates(this.awareness, [...controlled], null);
    if (conn.readyState === conn.OPEN || conn.readyState === conn.CONNECTING) conn.close();

    if (this.conns.size === 0) {
      void this.flush();
      this.unloadTimer = setTimeout(() => void this.unloadIfIdle(), UNLOAD_AFTER_IDLE_MS);
    }
  }

  private send(conn: WebSocket, message: Uint8Array): void {
    if (conn.readyState !== conn.OPEN) {
      if (conn.readyState !== conn.CONNECTING) this.removeConnection(conn);
      return;
    }
    conn.send(message, (err) => {
      if (err) this.removeConnection(conn);
    });
  }

  private broadcast(message: Uint8Array): void {
    for (const conn of this.conns.keys()) this.send(conn, message);
  }

  private markDirty(): void {
    const now = Date.now();
    if (!this.dirty) this.firstDirtyAt = now;
    this.dirty = true;
    clearTimeout(this.saveTimer);
    const waited = now - this.firstDirtyAt;
    const delay = Math.max(
      0,
      Math.min(this.options.saveDebounceMs, this.options.saveMaxWaitMs - waited),
    );
    this.saveTimer = setTimeout(() => void this.flush(), delay);
  }

  /** Writes the current state to disk if it changed. Saves never overlap. */
  async flush(): Promise<void> {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    while (this.saving) await this.saving;
    if (!this.dirty) return;
    this.dirty = false;
    const state = Y.encodeStateAsUpdate(this.doc);
    this.saving = this.options.store.save(this.id, state).catch((err: unknown) => {
      console.error(`[room ${this.id}] failed to save`, err);
      this.dirty = true; // retry on next change or flush
    });
    try {
      await this.saving;
    } finally {
      this.saving = undefined;
    }
  }

  private async unloadIfIdle(): Promise<void> {
    this.unloadTimer = undefined;
    await this.flush();
    if (this.conns.size > 0) return;
    if (this.dirty) {
      // The save failed (e.g. disk full): keep the room in memory and retry, never drop changes.
      this.unloadTimer = setTimeout(() => void this.unloadIfIdle(), UNLOAD_AFTER_IDLE_MS);
      return;
    }
    this.options.onUnload(this);
    this.awareness.destroy();
    this.doc.destroy();
  }
}
