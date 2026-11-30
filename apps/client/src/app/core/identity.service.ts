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

  save(roomId: string, name: string, color: string): PlayerIdentity {
    const identity: PlayerIdentity = {
      id: this.get(roomId)?.id ?? randomId(),
      name: name.trim(),
      color,
    };
    safeSet(identityKey(roomId), JSON.stringify(identity));
    safeSet(LAST_NAME_KEY, identity.name);
    return identity;
  }

  lastName(): string {
    return safeGet(LAST_NAME_KEY) ?? '';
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
