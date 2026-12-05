import { Injectable } from '@angular/core';
import type { PlayerIdentity } from '@battlemap/shared';
import { randomId } from './ids';

export const PLAYER_COLORS = [
  '#e4572e',
  '#f3a712',
  '#4caf50',
  '#29a3d6',
  '#6a4c93',
  '#d6409f',
  '#8d6e63',
  '#455a64',
] as const;

const LAST_NAME_KEY = 'battlemap:last-name';
const RECENT_ROOMS_KEY = 'battlemap:recent-rooms';
const MAX_RECENT_ROOMS = 10;

export interface RecentRoom {
  roomId: string;
  /** The name you used in that room (unknown for rooms joined only on another device). */
  name?: string;
}
const identityKey = (roomId: string) => `battlemap:identity:${roomId}`;

/**
 * Remembers who you are per room (D3): reopening the link rejoins as the same player,
 * so token ownership survives reloads and dropped connections.
 */
@Injectable({ providedIn: 'root' })
export class IdentityService {
  get(roomId: string): PlayerIdentity | undefined {
    const raw = safeGet(identityKey(roomId));
    if (!raw) return undefined;
    try {
      const value = JSON.parse(raw) as Partial<PlayerIdentity>;
      if (typeof value.id === 'string' && typeof value.name === 'string' && value.color) {
        return value as PlayerIdentity;
      }
    } catch {
      // fall through: treat as unknown player
    }
    return undefined;
  }

  /**
   * Remembers who you are in a room. `person` (with the invite gate, D20) makes the person's id the
   * player id; otherwise the id this device already had in the room, or a new random one.
   */
  save(
    roomId: string,
    name: string,
    color: string,
    person?: { id: string; name: string },
  ): PlayerIdentity {
    const identity: PlayerIdentity = {
      id: person?.id ?? this.get(roomId)?.id ?? randomId(),
      name: name.trim(),
      color,
      ...(person && { personName: person.name }),
    };
    safeSet(identityKey(roomId), JSON.stringify(identity));
    safeSet(LAST_NAME_KEY, identity.name);
    return identity;
  }

  lastName(): string {
    return safeGet(LAST_NAME_KEY) ?? '';
  }

  /** Remember a visited room so the start page can offer it again (most recent first). */
  touchRoom(roomId: string): void {
    const ids = [roomId, ...this.recentRoomIds().filter((id) => id !== roomId)];
    safeSet(RECENT_ROOMS_KEY, JSON.stringify(ids.slice(0, MAX_RECENT_ROOMS)));
  }

  recentRooms(): RecentRoom[] {
    return this.recentRoomIds().flatMap((roomId) => {
      const identity = this.get(roomId);
      return identity ? [{ roomId, name: identity.name }] : [];
    });
  }

  /** Removes a room from the list only; you keep your identity if you open its link again. */
  removeRecentRoom(roomId: string): void {
    safeSet(RECENT_ROOMS_KEY, JSON.stringify(this.recentRoomIds().filter((id) => id !== roomId)));
  }

  private recentRoomIds(): string[] {
    try {
      const value: unknown = JSON.parse(safeGet(RECENT_ROOMS_KEY) ?? '[]');
      return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
    } catch {
      return [];
    }
  }
}

// localStorage can throw (private mode, disabled storage); the app must keep working.
function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore
  }
}
