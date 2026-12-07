import { describe, expect, it } from 'vitest';
import { CELL } from '../board/grid-layer';
import { gridInGray } from './grid-detect';
import { alignedToGrid } from './map-fit';

/** Repeatable noise. */
function random(seed: number): () => number {
  return () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}

/** A map-like picture: shaded, noisy ground with dark grid lines (centres at offset + k·cell). */
function picture(
  w: number,
  h: number,
  grid?: { cell: number; x: number; y: number; width: number },
) {
  const rnd = random(42);
  const gray = new Float32Array(w * h);
  const onLine = (pos: number, offset: number) => {
    if (!grid) return false;
    const d = Math.abs((((pos + 0.5 - offset) % grid.cell) + grid.cell) % grid.cell);
    return Math.min(d, grid.cell - d) < grid.width / 2;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ground = 120 + 60 * Math.sin(x / 90) * Math.cos(y / 70) + rnd() * 50;
      gray[y * w + x] = onLine(x, grid?.x ?? 0) || onLine(y, grid?.y ?? 0) ? 40 : ground;
    }
  }
  return gray;
}

describe('gridInGray', () => {
  it('finds square size and first line to a fraction of a pixel', () => {
    const found = gridInGray(
      picture(900, 640, { cell: 37.3, x: 12.6, y: 30.2, width: 2 }),
      900,
      640,
    );
    expect(found).toBeDefined();
    expect(found!.cell).toBeCloseTo(37.3, 0);
    expect(Math.abs(found!.cell - 37.3)).toBeLessThan(0.1);
    expect(Math.abs(found!.offsetX - 12.6)).toBeLessThan(0.75);
    expect(Math.abs(found!.offsetY - 30.2)).toBeLessThan(0.75);
  });

  it('takes the square, not five, when every fifth line is drawn thicker', () => {
    const w = 800;
    // 1 px lines on pixels 5, 29, 53, …; every fifth one 3 px wide and black.
    const gray = picture(w, 600, { cell: 24, x: 5.5, y: 5.5, width: 1 });
    for (let y = 0; y < 600; y++) {
      for (let x = 5; x < w - 1; x += 120) gray.fill(0, y * w + x - 1, y * w + x + 2);
    }
    const found = gridInGray(gray, w, 600);
    expect(found?.cell).toBeCloseTo(24, 0);
    expect(Math.abs(found!.offsetX - 5.5)).toBeLessThan(0.75);
  });

  it('finds a faint grid drawn only inside the map, with heavy walls and a frame around it', () => {
    const w = 900;
    const h = 640;
    const gray = picture(w, h);
    const rnd = random(7);
    // Thin lines only in the inner area.
    for (let y = 80; y < h - 80; y++) {
      for (let x = 90; x < w - 90; x++) {
        if ((x - 11) % 30 === 0 || (y - 7) % 30 === 0) gray[y * w + x]! -= 70;
      }
    }
    // Thick black walls at random places and a frame around the picture.
    const block = (x0: number, y0: number, bw: number, bh: number) => {
      for (let y = y0; y < Math.min(h, y0 + bh); y++)
        gray.fill(0, y * w + x0, y * w + Math.min(w, x0 + bw));
    };
    for (let i = 0; i < 40; i++) {
      const long = 40 + rnd() * 200;
      const thick = 6 + rnd() * 10;
      const x = Math.floor(rnd() * w);
      const y = Math.floor(rnd() * h);
      if (i % 2) block(x, y, Math.round(long), Math.round(thick));
      else block(x, y, Math.round(thick), Math.round(long));
    }
    for (const at of [20, 24]) {
      block(at, at, w - 2 * at, 2);
      block(at, h - at, w - 2 * at, 2);
      block(at, at, 2, h - 2 * at);
      block(w - at, at, 2, h - 2 * at);
    }
    const found = gridInGray(gray, w, h);
    expect(found).toBeDefined();
    expect(Math.abs(found!.cell - 30)).toBeLessThan(0.2);
    expect(Math.abs((found!.offsetX % 30) - 11.5)).toBeLessThan(1);
    expect(Math.abs((found!.offsetY % 30) - 7.5)).toBeLessThan(1);
  });

  it('takes the square, not three, when a weak grid repeats more clearly at three squares', () => {
    // Made from one row pattern used across and down, so both directions score the same: faint
    // lines every 30 px plus short dark "walls" at random places, too weak for the first rule.
    const n = 600;
    const rnd = random(2);
    const f = new Float32Array(n).map(() => rnd() * 4);
    for (let i = 15; i < n; i += 30) f[i]! -= 30;
    for (let k = 0; k < 20; k++) {
      const start = Math.floor(rnd() * n);
      const end = Math.min(n, start + 4 + Math.floor(rnd() * 12));
      for (let i = start; i < end; i++) f[i]! -= 60;
    }
    const gray = new Float32Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) gray[y * n + x] = 128 + f[x]! + f[y]!;
    expect(gridInGray(gray, n, n)?.cell).toBeCloseTo(30, 0);
  });

  it('finds nothing in a picture without squares', () => {
    expect(gridInGray(picture(700, 500), 700, 500)).toBeUndefined();
  });
});

describe('alignedToGrid', () => {
  const bg = { url: '/x.webp', width: 1000, height: 800, x: 7, y: 7, scale: 1 };

  it('puts the picture lines onto board lines', () => {
    const placed = alignedToGrid(bg, { cell: 40, offsetX: 10, offsetY: 38 });
    expect(placed.scale).toBe(CELL / 40);
    // A thin strip before the first line is cut off; almost a whole square stays as a margin.
    expect(placed.x).toBeCloseTo(-12.5);
    expect(placed.y).toBeCloseTo(CELL - 47.5);
    for (const [offset, start] of [
      [10, placed.x],
      [38, placed.y],
    ] as const) {
      const line = start + (offset + 3 * 40) * placed.scale;
      expect(line / CELL).toBeCloseTo(Math.round(line / CELL));
    }
  });
});
