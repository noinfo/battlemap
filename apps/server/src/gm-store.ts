import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>;

const KEY_LENGTH = 32;

interface StoredPassword {
  salt: string;
  hash: string;
}

/**
 * GM passwords, one per room, stored as scrypt hashes next to the room document
 * (data/rooms/<room>.gm.json). The password never enters the shared Yjs document.
 */
export class GmStore {
  private readonly roomsDir: string;

  constructor(dataDir: string) {
    this.roomsDir = path.join(dataDir, 'rooms');
    fs.mkdirSync(this.roomsDir, { recursive: true });
  }

  private file(roomId: string): string {
    return path.join(this.roomsDir, `${roomId}.gm.json`);
  }

  private async read(roomId: string): Promise<StoredPassword | undefined> {
    try {
      return JSON.parse(await fsp.readFile(this.file(roomId), 'utf8')) as StoredPassword;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw err;
    }
  }

  async hasPassword(roomId: string): Promise<boolean> {
    return (await this.read(roomId)) !== undefined;
  }

  /** Sets the password if none exists yet. Returns false if one was already set. */
  async claim(roomId: string, password: string): Promise<boolean> {
    const salt = crypto.randomBytes(16);
    const hash = await scrypt(password, salt, KEY_LENGTH);
    const data: StoredPassword = { salt: salt.toString('base64'), hash: hash.toString('base64') };
    try {
      // 'wx' fails if the file exists: two people claiming at once can't both win.
      await fsp.writeFile(this.file(roomId), JSON.stringify(data), { flag: 'wx' });
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') return false;
      throw err;
    }
  }

  async verify(roomId: string, password: string): Promise<boolean> {
    const stored = await this.read(roomId);
    if (!stored) return false;
    const expected = Buffer.from(stored.hash, 'base64');
    const actual = await scrypt(password, Buffer.from(stored.salt, 'base64'), expected.length);
    return crypto.timingSafeEqual(expected, actual);
  }
}

/** Simple sliding-window limiter for failed GM logins (per client + room). */
export class AttemptLimiter {
  private readonly failures = new Map<string, number[]>();

  constructor(
    private readonly maxFailures = 10,
    private readonly windowMs = 10 * 60_000,
  ) {}

  private recent(key: string): number[] {
    const now = Date.now();
    const list = (this.failures.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (list.length > 0) this.failures.set(key, list);
    else this.failures.delete(key);
    return list;
  }

  isBlocked(key: string): boolean {
    return this.recent(key).length >= this.maxFailures;
  }

  recordFailure(key: string): void {
    this.failures.set(key, [...this.recent(key), Date.now()]);
  }
}
