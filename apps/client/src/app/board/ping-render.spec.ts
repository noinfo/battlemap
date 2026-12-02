import { describe, expect, it } from 'vitest';
import { edgeMarkerPosition } from './ping-render';

const view = { width: 800, height: 600 };

describe('edgeMarkerPosition', () => {
  it('shows no marker for a spot inside the view', () => {
    expect(edgeMarkerPosition({ x: 10, y: 590 }, view, 30)).toBeUndefined();
  });

  it('puts the marker on the right edge for a spot far to the right', () => {
    const m = edgeMarkerPosition({ x: 2000, y: 300 }, view, 30)!;
    expect(m.position.x).toBeCloseTo(770);
    expect(m.position.y).toBeCloseTo(300);
    expect(m.angle).toBeCloseTo(0);
  });

  it('puts the marker on the top edge for a spot above', () => {
    const m = edgeMarkerPosition({ x: 400, y: -500 }, view, 30)!;
    expect(m.position).toEqual({ x: 400, y: 30 });
    expect(m.angle).toBeCloseTo(-Math.PI / 2);
  });

  it('stays inside the view for a spot diagonally outside', () => {
    const m = edgeMarkerPosition({ x: -1000, y: 1500 }, view, 30)!;
    expect(m.position.x).toBeGreaterThanOrEqual(30);
    expect(m.position.y).toBeLessThanOrEqual(570);
    // On the edge of the inset rectangle.
    expect(Math.min(m.position.x - 30, 570 - m.position.y)).toBeCloseTo(0);
  });
});
