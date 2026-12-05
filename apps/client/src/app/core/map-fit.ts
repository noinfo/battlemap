import { clampGridSize, GRID_LIMITS, type GridSize, type SceneBackground } from '@battlemap/shared';
import { CELL } from '../board/grid-layer';

/**
 * Placing a picture on the grid: rather than bending the grid, the picture is moved and scaled
 * so that its own squares line up with ours. Tokens, drawings and fog stay on clean squares.
 */

/** Scale the picture so its width spans the given number of squares (keeps position). */
export function withSquaresAcross(bg: SceneBackground, squares: number): SceneBackground {
  return { ...bg, scale: (squares * CELL) / bg.width };
}

/** How many squares the picture spans with its current scale (one decimal). */
export function squaresAcross(bg: SceneBackground): number {
  return Math.round(((bg.width * bg.scale) / CELL) * 10) / 10;
}

/** Map size that covers the whole picture with its current scale and position. */
export function gridCovering(bg: SceneBackground): GridSize {
  return clampGridSize({
    cols: Math.ceil((bg.x + bg.width * bg.scale) / CELL - 0.05),
    rows: Math.ceil((bg.y + bg.height * bg.scale) / CELL - 0.05),
  });
}

/**
 * A new picture: fit its width to the map, at the top-left corner. Very tall pictures are
 * fitted by height instead so they stay within the maximum map size.
 */
export function initialBackground(
  url: string,
  width: number,
  height: number,
  grid: GridSize,
): SceneBackground {
  let scale = (grid.cols * CELL) / width;
  if ((height * scale) / CELL > GRID_LIMITS.max) scale = (GRID_LIMITS.max * CELL) / height;
  return { url, width, height, x: 0, y: 0, scale };
}

/**
 * Scales and moves the picture so the grid found in it (picture pixels) lies on the board's
 * squares. The first picture line goes onto a board line near the top-left corner: a thin strip
 * before it is cut off, a nearly whole square is left as a margin instead.
 */
export function alignedToGrid(
  bg: SceneBackground,
  found: { cell: number; offsetX: number; offsetY: number },
): SceneBackground {
  const scale = CELL / found.cell;
  const shift = (offset: number) => {
    const rest = (offset * scale) % CELL;
    return rest > CELL * 0.75 ? CELL - rest : -rest;
  };
  return { ...bg, scale, x: shift(found.offsetX), y: shift(found.offsetY) };
}
