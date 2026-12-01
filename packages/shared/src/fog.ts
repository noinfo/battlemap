/**
 * Fog of war (D15). A scene with fog switched on starts fully covered; the GM then reveals
 * and re-hides areas with marks, applied oldest first:
 *
 * - free:    brush stroke through [x0, y0, x1, y1, …] with a round brush of `width` (diameter)
 * - rect:    two opposite corners [x1, y1, x2, y2]
 * - ellipse: centre and a point on the edge [cx, cy, ex, ey] (a circle)
 *
 * Coordinates are board pixels (one square = 50 px), like drawings.
 */

export type FogMode = 'reveal' | 'hide';
export type FogShape = 'free' | 'rect' | 'ellipse';

export interface FogMark {
  id: string;
  /** Scene of the mark; missing = default scene. */
  sceneId?: string;
  mode: FogMode;
  shape: FogShape;
  points: number[];
  /** Brush diameter (free only). */
  width: number;
  createdAt: number;
}

/** Brush sizes in board pixels (half a square, one square, two squares). */
export const FOG_BRUSH_SIZES = { small: 25, medium: 50, large: 100 } as const;

/** Oldest first; ties by id so every client applies marks in the same order. */
export function sortFogMarks<T extends Pick<FogMark, 'createdAt' | 'id'>>(marks: T[]): T[] {
  return [...marks].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
}

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Bounding box of a mark (including the brush radius). */
export function fogMarkBounds(mark: Pick<FogMark, 'shape' | 'points' | 'width'>): Box {
  const p = mark.points;
  const [x1 = 0, y1 = 0, x2 = x1, y2 = y1] = p;
  if (mark.shape === 'ellipse') {
    const r = Math.hypot(x2 - x1, y2 - y1);
    return { minX: x1 - r, minY: y1 - r, maxX: x1 + r, maxY: y1 + r };
  }
  if (mark.shape === 'rect') {
    return {
      minX: Math.min(x1, x2),
      minY: Math.min(y1, y2),
      maxX: Math.max(x1, x2),
      maxY: Math.max(y1, y2),
    };
  }
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (let i = 0; i + 1 < p.length; i += 2) {
    box.minX = Math.min(box.minX, p[i]!);
    box.maxX = Math.max(box.maxX, p[i]!);
    box.minY = Math.min(box.minY, p[i + 1]!);
    box.maxY = Math.max(box.maxY, p[i + 1]!);
  }
  const r = mark.width / 2;
  return { minX: box.minX - r, minY: box.minY - r, maxX: box.maxX + r, maxY: box.maxY + r };
}

function distanceToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Whether a board point lies inside a mark. */
export function fogMarkContains(
  mark: Pick<FogMark, 'shape' | 'points' | 'width'>,
  x: number,
  y: number,
): boolean {
  const p = mark.points;
  const [x1 = 0, y1 = 0, x2 = x1, y2 = y1] = p;
  switch (mark.shape) {
    case 'rect':
      return (
        x >= Math.min(x1, x2) &&
        x <= Math.max(x1, x2) &&
        y >= Math.min(y1, y2) &&
        y <= Math.max(y1, y2)
      );
    case 'ellipse':
      return Math.hypot(x - x1, y - y1) <= Math.hypot(x2 - x1, y2 - y1);
    case 'free': {
      const r = mark.width / 2;
      if (p.length < 4) return Math.hypot(x - x1, y - y1) <= r;
      for (let i = 0; i + 3 < p.length; i += 2) {
        if (distanceToSegment(x, y, p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!) <= r) return true;
      }
      return false;
    }
  }
}

/**
 * Checks points against the fog. Build it once per fog change, then ask about many points
 * (e.g. every token). Marks must be sorted oldest first.
 */
export function fogChecker(marks: readonly FogMark[]): (x: number, y: number) => boolean {
  const prepared = marks.map((mark) => ({ mark, box: fogMarkBounds(mark) }));
  /** True if the point is covered by fog. */
  return (x, y) => {
    let covered = true;
    for (const { mark, box } of prepared) {
      if (x < box.minX || x > box.maxX || y < box.minY || y > box.maxY) continue;
      if (fogMarkContains(mark, x, y)) covered = mark.mode === 'hide';
    }
    return covered;
  };
}

/**
 * Whether players see a token: yes if any part of it is revealed (a token peeking out of the
 * fog is visible). Sampled on a 3×3 grid per square.
 */
export function tokenRevealed(
  token: { col: number; row: number; size: number },
  isCovered: (x: number, y: number) => boolean,
  cell = 50,
): boolean {
  const samples = 3 * token.size;
  const step = (token.size * cell) / samples;
  for (let i = 0; i < samples; i++) {
    for (let j = 0; j < samples; j++) {
      const x = token.col * cell + step * (i + 0.5);
      const y = token.row * cell + step * (j + 0.5);
      if (!isCovered(x, y)) return true;
    }
  }
  return false;
}

/** Repairs a stored mark; undefined if it can't be used. */
export function sanitizeFogMark(raw: Partial<FogMark> & { id: string }): FogMark | undefined {
  const points = Array.isArray(raw.points)
    ? raw.points.filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
    : [];
  if (points.length < 2 || points.length % 2 !== 0) return undefined;
  const shape: FogShape = raw.shape === 'rect' || raw.shape === 'ellipse' ? raw.shape : 'free';
  if (shape !== 'free' && points.length < 4) return undefined;
  const mark: FogMark = {
    id: raw.id,
    mode: raw.mode === 'hide' ? 'hide' : 'reveal',
    shape,
    points,
    width: typeof raw.width === 'number' && raw.width > 0 ? raw.width : FOG_BRUSH_SIZES.medium,
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : 0,
  };
  if (typeof raw.sceneId === 'string') mark.sceneId = raw.sceneId;
  return mark;
}
