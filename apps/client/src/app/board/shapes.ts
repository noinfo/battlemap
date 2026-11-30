import type { Stroke } from '@battlemap/shared';
import Konva from 'konva';
import { isLightColor } from '../ui/colors';
import { CELL } from './grid-layer';

export type DrawingLike = Pick<
  Stroke,
  'shape' | 'points' | 'color' | 'width' | 'fill' | 'text' | 'fontSize'
>;

/** Generous hit area so the eraser doesn't need pixel precision. */
const ERASER_HIT_WIDTH = 22;
const FILL_OPACITY = 0.35;

/** Konva node for a drawing of any shape. */
export function createDrawingNode(d: DrawingLike): Konva.Shape {
  const stroke = {
    stroke: d.color,
    strokeWidth: d.width,
    hitStrokeWidth: Math.max(d.width, ERASER_HIT_WIDTH),
  };
  const [x1 = 0, y1 = 0, x2 = x1, y2 = y1] = d.points;
  switch (d.shape ?? 'free') {
    case 'line':
      return new Konva.Line({ points: [x1, y1, x2, y2], lineCap: 'round', ...stroke });
    case 'rect':
      return new Konva.Rect({
        x: Math.min(x1, x2),
        y: Math.min(y1, y2),
        width: Math.abs(x2 - x1),
        height: Math.abs(y2 - y1),
        lineJoin: 'round',
        ...areaFill(d),
        ...stroke,
      });
    case 'ellipse':
      return new Konva.Circle({
        x: x1,
        y: y1,
        radius: Math.hypot(x2 - x1, y2 - y1),
        ...areaFill(d),
        ...stroke,
      });
    case 'text':
      return createTextNode(d);
    case 'free':
      return new Konva.Line({
        points: d.points,
        lineCap: 'round',
        lineJoin: 'round',
        tension: 0.4,
        ...stroke,
      });
  }
}

/** Filled: translucent colour. Outline only: no fill, and the empty inside doesn't react to the eraser. */
function areaFill(d: DrawingLike): Konva.ShapeConfig {
  return d.fill ? { fill: withAlpha(d.color, FILL_OPACITY) } : { fillEnabled: false };
}

/**
 * Text with an outline in the opposite brightness, so it stays readable on any map picture
 * (dark text gets a white halo, light text a dark one).
 */
function createTextNode(d: DrawingLike): Konva.Text {
  const fontSize = d.fontSize ?? 24;
  const [x = 0, y = 0] = d.points;
  return new Konva.Text({
    x,
    y,
    text: d.text ?? '',
    fontSize,
    fontStyle: 'bold',
    lineHeight: 1.15,
    fill: d.color,
    stroke: isLightColor(d.color) ? '#1a1a1a' : '#ffffff',
    strokeWidth: Math.max(2, fontSize / 7),
    fillAfterStrokeEnabled: true,
    lineJoin: 'round',
    // Generous hit area: the whole text box reacts to taps, drags and the eraser.
    // (Konva's own hit area for text is just the letters – gaps between them would miss.)
    hitFunc: (ctx, shape) => {
      ctx.setAttr('fillStyle', shape.colorKey);
      ctx.fillRect(-4, -4, shape.width() + 8, shape.height() + 8);
    },
  });
}

/** Is the shape big enough to keep? (A click without dragging draws nothing for shapes.) */
export function hasSize(d: DrawingLike): boolean {
  if ((d.shape ?? 'free') === 'free') return true;
  if (d.shape === 'text') return (d.text ?? '').trim().length > 0;
  const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = d.points;
  return Math.hypot(x2 - x1, y2 - y1) >= 4;
}

/** Measurement shown while drawing a shape, in squares. */
export function measure(d: DrawingLike): string | undefined {
  const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = d.points;
  const squares = (px: number) => formatSquares(px / CELL);
  switch (d.shape ?? 'free') {
    case 'line':
      return `${squares(Math.hypot(x2 - x1, y2 - y1))} squares`;
    case 'rect':
      return `${squares(Math.abs(x2 - x1))} × ${squares(Math.abs(y2 - y1))} squares`;
    case 'ellipse':
      return `radius ${squares(Math.hypot(x2 - x1, y2 - y1))} squares`;
    case 'free':
    case 'text':
      return undefined;
  }
}

function formatSquares(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * Snap a board position to the nearest half square: grid intersections, square centres and
 * edge midpoints. So a circle can be centred in a square with a radius of half a square.
 */
export function snapToGrid(p: Konva.Vector2d): Konva.Vector2d {
  const step = CELL / 2;
  return { x: Math.round(p.x / step) * step, y: Math.round(p.y / step) * step };
}

function withAlpha(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
