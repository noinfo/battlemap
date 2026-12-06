import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Invited people and their sessions (D20). Two files, so the command line and the server never
 * overwrite each other:
 *   data/auth/people.json    written by the command line (later also the admin page), read here
 *   data/auth/sessions.json  written only by the server
 *   data/auth/rooms.json     written only by the server: the rooms each person joined
 * Only SHA-256 hashes of invite tokens and session ids are stored, never the values themselves.
 */
export interface Person {
  id: string;
  name: string;
  inviteHash: string;
  revoked: boolean;
  /** Sessions created before this time (ms) no longer count ("logout" and "revoke"). */
  sessionsValidAfter: number;
  admin: boolean;
  createdAt: number;
}

export interface Session {
  hash: string;
  personId: string;
  createdAt: number;
  /** Updated at most once a day, together with the cookie renewal. */
  lastSeenAt: number;
}

export interface RoomVisit {
  roomId: string;
  lastVisitAt: number;
  /** Logged in as GM there (with the room's password) – on all of the person's devices. */
  gm?: boolean;
}

/** Longest room list kept per person (oldest visits drop off). */
export const MAX_ROOMS_PER_PERSON = 50;

export const SESSION_COOKIE = 'bm_session';
export const SESSION_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;
const RENEW_AFTER_MS = 24 * 60 * 60 * 1000;

export const newToken = (): string => crypto.randomBytes(32).toString('base64url');
export const sha256 = (value: string): string =>
  crypto.createHash('sha256').update(value).digest('hex');

export const authDir = (dataDir: string): string => path.join(dataDir, 'auth');
export const peopleFile = (dataDir: string): string => path.join(authDir(dataDir), 'people.json');
export const sessionsFile = (dataDir: string): string =>
  path.join(authDir(dataDir), 'sessions.json');
export const roomsFile = (dataDir: string): string => path.join(authDir(dataDir), 'rooms.json');

/** Atomic JSON write (temp file + rename), like the room files. */
export function writeJsonAtomic(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** Reads people.json. A missing file means nobody is invited (never "everyone may enter"). */
export function readPeople(dataDir: string): Person[] {
  try {
    const data = JSON.parse(fs.readFileSync(peopleFile(dataDir), 'utf8')) as { people?: Person[] };
    return Array.isArray(data.people) ? data.people : [];
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
}

export function readSessions(dataDir: string): Session[] {
  try {
    const data = JSON.parse(fs.readFileSync(sessionsFile(dataDir), 'utf8')) as {
      sessions?: Session[];
    };
    return Array.isArray(data.sessions) ? data.sessions : [];
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
}

/** Reads rooms.json: person id → rooms, most recent first. */
export function readRooms(dataDir: string): Record<string, RoomVisit[]> {
  try {
    const data = JSON.parse(fs.readFileSync(roomsFile(dataDir), 'utf8')) as {
      rooms?: Record<string, RoomVisit[]>;
    };
    return data.rooms && typeof data.rooms === 'object' ? data.rooms : {};
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw err;
  }
}

/** Reads the session id from a Cookie header. */
export function sessionIdFromCookie(header: string | undefined): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === SESSION_COOKIE) return rest.join('=') || undefined;
  }
  return undefined;
}

const expired = (session: Session): boolean => Date.now() - session.lastSeenAt > SESSION_MAX_AGE_MS;

export interface Resolved {
  person: Person;
  session: Session;
  /** True when the cookie should be sent again (renewed at most once a day). */
  renew: boolean;
}

export class AuthStore {
  private people: Person[] = [];
  private peopleStamp = '';
  private readonly sessions = new Map<string, Session>();
  private readonly rooms = new Map<string, RoomVisit[]>();
  private saveTimer: NodeJS.Timeout | undefined;

  constructor(
    private readonly dataDir: string,
    private readonly saveDelayMs = 1000,
  ) {
    for (const session of readSessions(dataDir)) this.sessions.set(session.hash, session);
    for (const [personId, visits] of Object.entries(readRooms(dataDir))) {
      if (Array.isArray(visits)) this.rooms.set(personId, visits);
    }
    this.refresh();
  }

  /**
   * Reloads people.json if it changed (the command line wrote it). Returns true if it did. A file
   * that can't be read keeps the last good list, so a half-edited file never locks everyone out.
   */
  refresh(): boolean {
    let stamp: string;
    try {
      const stat = fs.statSync(peopleFile(this.dataDir));
      stamp = `${stat.mtimeMs}:${stat.size}`;
    } catch {
      stamp = 'missing';
    }
    if (stamp === this.peopleStamp) return false;
    try {
      this.people = readPeople(this.dataDir);
      this.peopleStamp = stamp;
      return true;
    } catch (err) {
      console.error('[auth] people.json could not be read, keeping the last version', err);
      return false;
    }
  }

  private findPerson(id: string): Person | undefined {
    return this.people.find((p) => p.id === id);
  }

  private isValid(session: Session | undefined): Person | undefined {
    if (!session || expired(session)) return undefined;
    const person = this.findPerson(session.personId);
    if (!person || person.revoked || session.createdAt < person.sessionsValidAfter)
      return undefined;
    return person;
  }

  /** Opens a session for a valid invite token. Returns the new session id (the cookie value). */
  join(token: string): { sessionId: string; person: Person } | undefined {
    this.refresh();
    const hash = sha256(token);
    const person = this.people.find((p) => p.inviteHash === hash && !p.revoked);
    if (!person) return undefined;
    const sessionId = newToken();
    // Never before sessionsValidAfter: "logout" sets it 1 ms ahead, and a new join must still count.
    const now = Math.max(Date.now(), person.sessionsValidAfter);
    this.sessions.set(sha256(sessionId), {
      hash: sha256(sessionId),
      personId: person.id,
      createdAt: now,
      lastSeenAt: now,
    });
    this.scheduleSave();
    return { sessionId, person };
  }

  /** The person behind a Cookie header, or undefined. */
  resolve(cookieHeader: string | undefined): Resolved | undefined {
    const sessionId = sessionIdFromCookie(cookieHeader);
    if (!sessionId) return undefined;
    this.refresh();
    const session = this.sessions.get(sha256(sessionId));
    const person = this.isValid(session);
    if (!person || !session) return undefined;
    const renew = Date.now() - session.lastSeenAt > RENEW_AFTER_MS;
    if (renew) {
      session.lastSeenAt = Date.now();
      this.scheduleSave();
    }
    return { person, session, renew };
  }

  /** Whether a session (by hash) still counts, e.g. for open WebSocket connections. */
  isSessionValid(hash: string): boolean {
    return this.isValid(this.sessions.get(hash)) !== undefined;
  }

  /** Remembers that a person opened a room (moves it to the top of their list). */
  recordVisit(personId: string, roomId: string): void {
    const old = this.roomsOf(personId).find((v) => v.roomId === roomId);
    const others = this.roomsOf(personId).filter((v) => v !== old);
    const visits = [{ roomId, lastVisitAt: Date.now(), ...(old?.gm && { gm: true }) }, ...others];
    this.rooms.set(personId, visits.slice(0, MAX_ROOMS_PER_PERSON));
    this.scheduleSave();
  }

  /** The rooms a person joined, most recent first. */
  roomsOf(personId: string): RoomVisit[] {
    return this.rooms.get(personId) ?? [];
  }

  /** Remembers (or forgets) that the person is GM in a room; adds the room to their list. */
  setGm(personId: string, roomId: string, gm: boolean): void {
    const visits = this.roomsOf(personId);
    const visit = visits.find((v) => v.roomId === roomId);
    if (!visit && !gm) return;
    const updated: RoomVisit = { ...(visit ?? { roomId, lastVisitAt: Date.now() }) };
    if (gm) updated.gm = true;
    else delete updated.gm;
    this.rooms.set(
      personId,
      visit
        ? visits.map((v) => (v === visit ? updated : v))
        : [updated, ...visits].slice(0, MAX_ROOMS_PER_PERSON),
    );
    this.scheduleSave();
  }

  /** Removes a room from a person's list only; the room itself stays. */
  forgetRoom(personId: string, roomId: string): void {
    const visits = this.roomsOf(personId);
    if (!visits.some((v) => v.roomId === roomId)) return;
    this.rooms.set(
      personId,
      visits.filter((v) => v.roomId !== roomId),
    );
    this.scheduleSave();
  }

  private scheduleSave(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined;
      this.save();
    }, this.saveDelayMs);
    this.saveTimer.unref();
  }

  /**
   * Writes sessions.json and rooms.json now, dropping sessions that can never count again. A session
   * whose person isn't in the list is kept: people.json may just be unreadable right now.
   */
  save(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    for (const [hash, session] of this.sessions) {
      if (!this.isValid(session) && (this.findPerson(session.personId) || expired(session))) {
        this.sessions.delete(hash);
      }
    }
    try {
      writeJsonAtomic(sessionsFile(this.dataDir), { sessions: [...this.sessions.values()] });
      writeJsonAtomic(roomsFile(this.dataDir), { rooms: Object.fromEntries(this.rooms) });
    } catch (err) {
      // Both stay in memory and are written with the next change.
      console.error('[auth] sessions.json or rooms.json could not be saved', err);
    }
  }
}
