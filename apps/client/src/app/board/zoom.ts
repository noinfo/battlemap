/**
 * Zoom rules for the board, kept free of Konva so they can be tested.
 *
 * Landing on a useful size matters more than a perfectly "glued" pinch: pinching is damped,
 * ignores tiny finger wobble, and settles on a nearby preset level when the fingers lift.
 * The buttons and the mouse wheel step through the same presets.
 */

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 3;
/** Normal size: one square = 50 screen pixels. The reset button goes back here. */
export const DEFAULT_ZOOM = 1;

/** Levels the zoom buttons and the mouse wheel step through (and pinching settles on). */
export const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3] as const;

/**
 * How strongly the zoom follows the fingers: 1 = exactly, lower = calmer.
 * Spreading the fingers to twice the distance zooms by 2^0.7 ≈ 1.6×.
 */
export const PINCH_SENSITIVITY = 0.7;
/** Fingers must spread or close this much (±) before a two-finger gesture starts zooming. */
export const PINCH_DEADBAND = 0.08;
/** When the fingers lift, a zoom this close (±) to a preset settles on that preset. */
export const SNAP_TOLERANCE = 0.07;

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** The next preset level in the given direction (+1 = in, −1 = out). */
export function stepZoom(zoom: number, direction: 1 | -1): number {
  const eps = 0.005;
  if (direction > 0) return ZOOM_STEPS.find((s) => s > zoom + eps) ?? MAX_ZOOM;
  return [...ZOOM_STEPS].reverse().find((s) => s < zoom - eps) ?? MIN_ZOOM;
}

/** A preset level if `zoom` is close to one, otherwise `zoom` unchanged. */
export function snapZoom(zoom: number, tolerance = SNAP_TOLERANCE): number {
  let best = zoom;
  let bestDiff = tolerance;
  for (const step of ZOOM_STEPS) {
    const diff = Math.abs(zoom / step - 1);
    if (diff <= bestDiff) {
      best = step;
      bestDiff = diff;
    }
  }
  return best;
}

/** Zoom during a pinch, from the zoom and finger distance when zooming started. */
export function pinchZoom(startZoom: number, startDistance: number, distance: number): number {
  if (startDistance <= 0) return startZoom;
  return clampZoom(startZoom * Math.pow(distance / startDistance, PINCH_SENSITIVITY));
}

/** Whether the fingers moved apart/together enough to start zooming (not just panning). */
export function pinchStartsZoom(startDistance: number, distance: number): boolean {
  if (startDistance <= 0) return false;
  return Math.abs(Math.log(distance / startDistance)) > Math.log(1 + PINCH_DEADBAND);
}

/** Largest zoom at which a box of the given size fits into the view (with padding). */
export function fitZoom(
  content: { width: number; height: number },
  view: { width: number; height: number },
  padding = 16,
): number {
  const w = Math.max(1, view.width - 2 * padding);
  const h = Math.max(1, view.height - 2 * padding);
  return clampZoom(Math.min(w / content.width, h / content.height));
}

export function formatZoom(zoom: number): string {
  return `${Math.round(zoom * 100)} %`;
}

export type WheelIntent = 'pinch' | 'step' | 'pan';

/**
 * What a wheel event means:
 * - `pinch`: trackpad pinch (browsers send it as a wheel event with Ctrl held) → smooth zoom
 * - `step`: a mouse wheel notch → next preset level
 * - `pan`: two-finger scrolling on a trackpad → move the map
 */
export function wheelIntent(e: {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
}): WheelIntent {
  if (e.ctrlKey) return 'pinch';
  // Mouse wheels scroll in lines (Firefox) or in big notches without sideways movement;
  // trackpads send many small or sideways deltas.
  if (e.deltaMode !== 0) return 'step';
  if (e.deltaX === 0 && Math.abs(e.deltaY) >= 50) return 'step';
  return 'pan';
}

/** Zoom factor for one trackpad-pinch wheel event (smooth, limited per event). */
export function wheelPinchFactor(deltaY: number): number {
  const d = Math.max(-25, Math.min(25, deltaY));
  return Math.exp(-d * 0.01);
}
