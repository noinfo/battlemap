/**
 * Shared document model. This is the spike version (T0.6); the full model follows in T0.3.
 *
 * Yjs document layout:
 *   doc.getMap('tokens')  → id → Token (plain JSON values, replaced as a whole on change)
 *
 * Awareness state (ephemeral, per connected client) → PresenceState
 */

/** WebSocket path prefix; the room id is appended: `/yjs/<roomId>`. */
export const YJS_PATH = '/yjs';

export const DOC_KEYS = {
  tokens: 'tokens',
} as const;

export interface PlayerIdentity {
  /** Stable id, stored in the browser so a reconnect/rejoin keeps ownership. */
  id: string;
  name: string;
  /** CSS colour, e.g. "#e4572e". */
  color: string;
}

export interface Token {
  id: string;
  /** Top-left cell. */
  col: number;
  row: number;
  /** Size in squares (1 = 1×1). */
  size: number;
  /** Quick token: short label shown on a coloured square. */
  label: string;
  color: string;
  /** Advisory owner (PlayerIdentity.id); undefined = GM/unowned. */
  ownerId?: string;
  /** Optional name plate. */
  name?: string;
  showNamePlate?: boolean;
}

export interface PresenceState {
  user: PlayerIdentity;
  /** Token currently being dragged by this user, with its live pixel position on the board. */
  drag?: { tokenId: string; x: number; y: number } | null;
}

/** Room ids are used in URLs and file names: keep them simple. */
export const ROOM_ID_PATTERN = /^[a-z0-9-]{3,64}$/;

export function isValidRoomId(id: string): boolean {
  return ROOM_ID_PATTERN.test(id);
}
