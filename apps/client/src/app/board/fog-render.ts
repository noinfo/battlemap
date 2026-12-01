import type { FogMark } from '@battlemap/shared';
import Konva from 'konva';

/** Colour of the fog (dark slate; players see it solid, the GM see-through). */
export const FOG_COLOR = '#262b33';
/** How much the GM sees through the fog (CSS opacity of the fog layer). */
export const GM_FOG_OPACITY = 0.55;

export type FogMarkLike = Pick<FogMark, 'mode' | 'shape' | 'points' | 'width'>;

/**
 * Konva node for one fog mark. All marks are drawn in order on the fog layer: "reveal" cuts
 * the fog away (destination-out), "hide" paints it back.
 */
export function createFogNode(mark: FogMarkLike): Konva.Shape {
  const paint: Konva.ShapeConfig = {
    globalCompositeOperation: mark.mode === 'reveal' ? 'destination-out' : 'source-over',
    listening: false,
    perfectDrawEnabled: false,
  };
  const color = mark.mode === 'reveal' ? '#000000' : FOG_COLOR;
  const [x1 = 0, y1 = 0, x2 = x1, y2 = y1] = mark.points;
  switch (mark.shape) {
    case 'rect':
      return new Konva.Rect({
        x: Math.min(x1, x2),
        y: Math.min(y1, y2),
        width: Math.abs(x2 - x1),
        height: Math.abs(y2 - y1),
        fill: color,
        ...paint,
      });
    case 'ellipse':
      return new Konva.Circle({
        x: x1,
        y: y1,
        radius: Math.hypot(x2 - x1, y2 - y1),
        fill: color,
        ...paint,
      });
    case 'free': {
      // A single tap: a dot (zero-length line with round ends).
      const points = mark.points.length >= 4 ? mark.points : [x1, y1, x1, y1];
      return new Konva.Line({
        points,
        stroke: color,
        strokeWidth: mark.width,
        lineCap: 'round',
        lineJoin: 'round',
        ...paint,
      });
    }
  }
}

/** Outline previewing the brush under the pointer (fog tool). */
export function createBrushRing(): Konva.Circle {
  return new Konva.Circle({
    radius: 25,
    stroke: '#ffffff',
    strokeWidth: 2,
    dash: [6, 4],
    shadowColor: '#000000',
    shadowBlur: 2,
    shadowOpacity: 0.8,
    listening: false,
    visible: false,
    strokeScaleEnabled: false,
  });
}
