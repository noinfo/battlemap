/**
 * Finds the squares drawn in a map picture, so the picture can be lined up with the board grid
 * automatically (the GM fine-tunes afterwards). Works on brightness changes: grid lines make
 * evenly spaced peaks when the changes are summed up per column and per row.
 */

/** A grid found in a picture, in the picture's own pixels. */
export interface DetectedGrid {
  /** Size of one square. */
  cell: number;
  /** Centre of the first grid line from the left / top edge. */
  offsetX: number;
  offsetY: number;
}

/** Larger pictures are scaled down for the search: fast enough on iPads, still sub-pixel exact. */
const ANALYSIS_MAX_SIDE = 2048;
/** Smallest square searched for, in analysis pixels. */
const MIN_PERIOD = 6;
/** How regular the peaks must be (autocorrelation, 0–1) to count as a grid right away. */
const MIN_STRENGTH = 0.4;
/** Weaker peaks count if they repeat this strongly at one, two and three squares. */
const MIN_REPEAT_STRENGTH = 0.2;
/** A shorter spacing wins if it scores at least this share of the best one. */
const SHORTER_SPACING_SHARE = 0.6;
/** Horizontal and vertical spacing must be at least this close (squares, not rectangles). */
const SAME_SPACING = 0.04;

/** Loads a picture (same origin) and looks for its grid. Undefined if there is none. */
export async function detectGrid(url: string): Promise<DetectedGrid | undefined> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const factor = Math.min(1, ANALYSIS_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * factor));
  const h = Math.max(1, Math.round(img.naturalHeight * factor));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return undefined;
  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  canvas.width = canvas.height = 0; // free memory right away (iPads)
  const gray = new Float32Array(w * h);
  for (let i = 0; i < gray.length; i++) {
    gray[i] = 0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!;
  }
  const found = gridInGray(gray, w, h);
  if (!found) return undefined;
  const kx = img.naturalWidth / w;
  const ky = img.naturalHeight / h;
  return { cell: found.cell * kx, offsetX: found.offsetX * kx, offsetY: found.offsetY * ky };
}

/** The grid in a greyscale picture (row by row, `w` × `h`), in its pixels. */
export function gridInGray(gray: Float32Array, w: number, h: number): DetectedGrid | undefined {
  // cols[x]: change between pixel x and x+1, summed over all rows (vertical lines); rows likewise.
  const cols = new Float32Array(Math.max(0, w - 1));
  const rows = new Float32Array(Math.max(0, h - 1));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = gray[y * w + x]!;
      if (x < w - 1) cols[x]! += Math.abs(gray[y * w + x + 1]! - v);
      if (y < h - 1) rows[y]! += Math.abs(gray[(y + 1) * w + x]! - v);
    }
  }
  const sx = blurred(peaksOnly(cols));
  const sy = blurred(peaksOnly(rows));
  const px = period(sx);
  const py = period(sy);
  // A drawn grid has squares: the same spacing across and down. Floor tiles and wall blocks
  // rarely agree that well, so this keeps patterns in the picture from being taken for a grid.
  if (!px || !py) return undefined;
  if (Math.abs(px.period - py.period) / Math.max(px.period, py.period) > SAME_SPACING) {
    return undefined;
  }
  const cell = (px.period + py.period) / 2;
  // A line between pixels i and i+1 sums into index i; a line on pixel L peaks at L-1 and L,
  // so its centre (pixel L spans L…L+1) is the peak index + 1.
  return { cell, offsetX: phase(sx, cell) + 1, offsetY: phase(sy, cell) + 1 };
}

/**
 * A line shows as two edges with a gap; and thin lines at a spacing like 37.3 px only half
 * overlap one square apart. A slight blur makes one peak per line, centred on it.
 */
function blurred(s: Float32Array): Float32Array {
  return s.map((_, i) => {
    let sum = 0;
    for (let d = -2; d <= 2; d++) sum += (s[i + d] ?? 0) * (3 - Math.abs(d));
    return sum / 9;
  });
}

/** Removes slow changes (shading, terrain) and keeps the sharp peaks of lines. */
function peaksOnly(profile: Float32Array, radius = 7): Float32Array {
  const n = profile.length;
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i]! + profile[i]!;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - radius);
    const b = Math.min(n, i + radius + 1);
    out[i] = Math.max(0, profile[i]! - (prefix[b]! - prefix[a]!) / (b - a));
  }
  return out;
}

/**
 * The spacing of regular peaks: the shortest lag with (nearly) the strongest autocorrelation,
 * so twice the square size never wins over the square itself. If nothing is strong enough, the
 * same among lags that repeat at one, two and three squares. Then refined to sub-pixels.
 */
function period(s: Float32Array): { period: number } | undefined {
  const n = s.length;
  const maxLag = Math.floor(n / 2); // at least two squares across
  if (maxLag <= MIN_PERIOD + 1) return undefined;
  let mean = 0;
  for (const v of s) mean += v;
  mean /= n;
  const z = s.map((v) => v - mean);
  let energy = 0;
  for (const v of z) energy += v * v;
  if (energy === 0) return undefined;
  const ac = new Float32Array(maxLag + 2);
  for (let lag = MIN_PERIOD - 1; lag <= maxLag + 1; lag++) {
    let sum = 0;
    for (let i = 0; i + lag < n; i++) sum += z[i]! * z[i + lag]!;
    ac[lag] = (sum / (n - lag)) * (n / energy); // corrected for the shrinking overlap
  }
  const peaks: number[] = [];
  for (let lag = MIN_PERIOD; lag <= maxLag; lag++) {
    if (ac[lag]! >= ac[lag - 1]! && ac[lag]! > ac[lag + 1]!) peaks.push(lag);
  }
  const best = Math.max(0, ...peaks.map((lag) => ac[lag]!));
  // Every n-th line drawn thicker makes n squares score higher: the square still wins if close.
  // A grid drawn only on the floors (walls, frame and legend around it) scores lower, but the
  // same at one, two and three squares: that regularity counts too.
  const repeats = (l: number, min: number) => [1, 2, 3].every((k) => near(ac, k * l) >= min);
  let lag: number | undefined;
  if (best >= MIN_STRENGTH) {
    lag = peaks.find((l) => ac[l]! >= SHORTER_SPACING_SHARE * best);
  } else {
    const top = Math.max(
      0,
      ...peaks.filter((l) => repeats(l, MIN_REPEAT_STRENGTH)).map((l) => ac[l]!),
    );
    if (top > 0) lag = peaks.find((l) => repeats(l, SHORTER_SPACING_SHARE * top));
  }
  if (lag === undefined) return undefined;
  // Sub-pixel: the spacing whose evenly spaced comb collects the most peak height.
  let bestPeriod = lag;
  let bestScore = -1;
  for (let p = lag - 1; p <= lag + 1; p += 0.02) {
    const score = combScore(s, p, phase(s, p));
    if (score > bestScore) [bestScore, bestPeriod] = [score, p];
  }
  return { period: bestPeriod };
}

/** The strongest autocorrelation within one pixel of a lag (multiples drift by rounding). */
function near(ac: Float32Array, lag: number): number {
  return Math.max(ac[lag - 1] ?? 0, ac[lag] ?? 0, ac[lag + 1] ?? 0);
}

/** Where the first line of a comb with this spacing sits (0 … period). */
function phase(s: Float32Array, period: number): number {
  let best = 0;
  let bestScore = -1;
  for (let start = 0; start < period; start += 0.25) {
    const score = combScore(s, period, start);
    if (score > bestScore) [bestScore, best] = [score, start];
  }
  return best;
}

/** Average height at start, start + period, … (linearly interpolated). */
function combScore(s: Float32Array, period: number, start: number): number {
  let sum = 0;
  let count = 0;
  for (let at = start; at < s.length - 1; at += period) {
    const i = Math.floor(at);
    const f = at - i;
    sum += s[i]! * (1 - f) + s[i + 1]! * f;
    count++;
  }
  return count ? sum / count : 0;
}
