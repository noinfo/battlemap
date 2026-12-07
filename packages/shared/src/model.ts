/**
 * Shared document model.
 *
 * Yjs document layout:
 *   doc.getMap('tokens')   → id → Token          (plain JSON values, replaced as a whole on change)
 *   doc.getMap('strokes')  → id → Stroke
 *   doc.getMap('players')  → player id → PlayerIdentity (everyone who ever joined; for names/owners)
 *   doc.getMap('scenes')   → scene id → Scene (see scenes.ts; empty in rooms from before scenes)
 *   doc.getMap('fog')      → id → FogMark (reveal/hide marks per scene, see fog.ts)
 *   doc.getMap('settings') → 'activeSceneId' → string; legacy 'grid' → GridSize (map size of the
 *                            default scene in rooms from before scenes)
 *   doc.getMap('initiative') → 'entries' → InitiativeEntry[], 'currentId' → string | null,
 *                              'round' → number
 *   doc.getMap('pictures') → picture URL → TokenPicture (token pictures for reuse, D22)
 *
 * Awareness state (ephemeral, per connected client) → PresenceState
 */

/** WebSocket path prefix; the room id is appended: `/yjs/<roomId>`. */
export const YJS_PATH = '/yjs';

export const DOC_KEYS = {
  tokens: 'tokens',
  strokes: 'strokes',
  players: 'players',
  settings: 'settings',
  initiative: 'initiative',
  scenes: 'scenes',
  fog: 'fog',
  pictures: 'pictures',
} as const;

/**
 * One line in the initiative order: either a token (its name/picture shown live) or a free
 * text entry such as "Lair action". No initiative values – just the order.
 */
export interface InitiativeEntry {
  id: string;
  tokenId?: string;
  label?: string;
}

/** Size of the battle map in squares (GM setting). */
export interface GridSize {
  cols: number;
  rows: number;
}

export const DEFAULT_GRID: GridSize = { cols: 24, rows: 16 };
export const GRID_LIMITS = { min: 2, max: 40 } as const;

export function clampGridSize(size: Partial<GridSize> | undefined): GridSize {
  const fix = (n: unknown, fallback: number) =>
    typeof n === 'number' && Number.isFinite(n)
      ? Math.min(GRID_LIMITS.max, Math.max(GRID_LIMITS.min, Math.round(n)))
      : fallback;
  return { cols: fix(size?.cols, DEFAULT_GRID.cols), rows: fix(size?.rows, DEFAULT_GRID.rows) };
}

export interface PlayerIdentity {
  /**
   * Stable id. With the invite gate it is the person's id (the same on all their devices, D20);
   * without it a random id stored in the browser, so a reconnect/rejoin keeps ownership.
   */
  id: string;
  /** The name used in this room (may be a character name). */
  name: string;
  /** CSS colour, e.g. "#e4572e". */
  color: string;
  /** The invited person's name (from `auth add`), so everyone knows who plays whom (D20). */
  personName?: string;
}

export const TOKEN_SIZES = [1, 2, 3, 4] as const;

export interface Token {
  id: string;
  /** Scene the token is on; missing = default scene (rooms from before scenes). */
  sceneId?: string;
  /** Top-left cell. */
  col: number;
  row: number;
  /** Size in squares (1 = 1×1). */
  size: number;
  /** Short label (initials) shown when there is no image. */
  label: string;
  /** Background colour (also behind transparent images). */
  color: string;
  /** Uploaded picture (URL path, e.g. /uploads/<room>/<hash>.webp). */
  image?: string;
  /** Advisory owner (PlayerIdentity.id); undefined = GM/unowned (e.g. enemies). */
  ownerId?: string;
  /** Optional name plate. */
  name?: string;
  showNamePlate?: boolean;
  /** Free-text statuses such as "Prone" (D21), cleaned with `cleanStatuses`. */
  statuses?: string[];
}

export type StrokeShape = 'free' | 'line' | 'rect' | 'ellipse' | 'text';

/**
 * Something drawn on the map, like with a wet-erase marker. Points are board pixels:
 * - free:    the path [x0, y0, x1, y1, …]
 * - line:    start and end [x1, y1, x2, y2]
 * - rect:    two opposite corners [x1, y1, x2, y2]
 * - ellipse: centre and a point on the edge [cx, cy, ex, ey] (a circle)
 * - text:    top-left corner [x, y]; the words are in `text`, the size in `fontSize`
 */
export interface Stroke {
  id: string;
  /** Scene the drawing is on; missing = default scene. */
  sceneId?: string;
  /** Missing in strokes from older versions = 'free'. */
  shape?: StrokeShape;
  points: number[];
  color: string;
  width: number;
  /**
   * GM drawing under the fog (map details such as traps or secret doors): drawn below the tokens
   * and the fog, so players only see it where the map is revealed. Missing = above the fog.
   */
  underFog?: boolean;
  /** rect/ellipse: filled (translucent) instead of outline only. */
  fill?: boolean;
  /** text: the words (may contain line breaks) and the letter size in board pixels. */
  text?: string;
  fontSize?: number;
  authorId: string;
  createdAt: number;
}

export const PEN_COLORS = [
  '#222222',
  '#ffffff',
  '#d32f2f',
  '#e08a00',
  '#1f9d3a',
  '#1e63c4',
  '#7b3fb0',
  '#795548',
];
export const PEN_WIDTHS = { thin: 3, medium: 6, thick: 14 } as const;
/** Text sizes (board pixels; a square is 50) matching the thin / medium / thick choice. */
export const TEXT_SIZES: Record<number, number> = { 3: 16, 6: 24, 14: 36 };
export const TEXT_MAX_LENGTH = 200;

export interface PresenceState {
  user: PlayerIdentity;
  isGm?: boolean;
  /** Token currently being dragged by this user, with its live pixel position on the board. */
  drag?: { tokenId: string; x: number; y: number } | null;
  /** Line currently being drawn (not yet committed to the document). */
  drawing?: Pick<
    Stroke,
    'shape' | 'points' | 'color' | 'width' | 'fill' | 'text' | 'fontSize'
  > | null;
  /**
   * Last ping ("look here!"), shown to everyone on that scene with this player's name and colour.
   * A new id means a new ping; the sender clears it after `PING_DURATION_MS`.
   */
  ping?: Ping | null;
  /** Live pointer while holding and moving with the Ping tool (board pixels). */
  pointer?: { sceneId: string; x: number; y: number } | null;
}

export interface Ping {
  id: string;
  sceneId: string;
  /** Board pixels. */
  x: number;
  y: number;
}

/** How long a ping stays visible (it fades out towards the end). */
export const PING_DURATION_MS = 3500;

/** Room ids are used in URLs and file names: keep them simple. */
export const ROOM_ID_PATTERN = /^[a-z0-9-]{3,64}$/;

export function isValidRoomId(id: string): boolean {
  return ROOM_ID_PATTERN.test(id);
}

/* ---------- HTTP API ---------- */

export const API_PATH = '/api';
export const UPLOADS_PATH = '/uploads';
/** Personal invite links: `/join?k=<token>` (D20). */
export const JOIN_PATH = '/join';
/** WebSocket close code when someone's access has ended (revoked or signed out by the GM). */
export const ACCESS_ENDED_CLOSE_CODE = 4401;

/** GET /api/me: the invited person this browser belongs to (D20). */
export interface MeResponse {
  /** null when the server runs without the invite gate (local development). */
  person: { id: string; name: string; admin: boolean } | null;
}

/**
 * GET /api/me/rooms: the rooms this person joined, on any device, most recent first (D20).
 * DELETE /api/me/rooms/<room> removes one from the list (the room itself stays).
 */
export interface MyRoomsResponse {
  /** `gm`: logged in as GM there, on any of the person's devices. */
  rooms: { roomId: string; lastVisitAt: number; gm?: boolean }[];
}

export const GM_PASSWORD_MIN_LENGTH = 4;

/** GET /api/rooms/<room>: whether a room with this name exists already. */
export interface RoomStatusResponse {
  exists: boolean;
}

export interface GmStatusResponse {
  hasPassword: boolean;
}

export interface GmRequest {
  /** "claim": set the password for a room that has none yet; "login": check it; "leave": stop. */
  action: 'claim' | 'login' | 'leave';
  password?: string;
}

export type GmErrorCode = 'wrong-password' | 'already-set' | 'too-short' | 'too-many-attempts';

export interface ImageUploadResponse {
  url: string;
}

/** Token pictures are cropped/resized in the browser before upload. */
export const TOKEN_IMAGE_SIZE = 256;
/** Map pictures are scaled down in the browser to at most this many pixels on the long side. */
export const MAP_IMAGE_MAX_SIDE = 4096;
/** Upload limit (map pictures; token pictures are much smaller). */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
