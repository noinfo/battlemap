import { describe, expect, it } from 'vitest';
import {
  fitZoom,
  formatZoom,
  MAX_ZOOM,
  MIN_ZOOM,
  pinchStartsZoom,
  pinchZoom,
  snapZoom,
  stepZoom,
  wheelIntent,
} from './zoom';

describe('stepZoom', () => {
  it('steps through the presets', () => {
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(1, -1)).toBe(0.75);
  });

  it('lands on a preset from an in-between zoom', () => {
    expect(stepZoom(1.1, 1)).toBe(1.25);
    expect(stepZoom(1.1, -1)).toBe(1);
  });

  it('stays within the limits', () => {
    expect(stepZoom(MAX_ZOOM, 1)).toBe(MAX_ZOOM);
    expect(stepZoom(MIN_ZOOM, -1)).toBe(MIN_ZOOM);
  });
});

describe('snapZoom', () => {
  it('settles on a nearby preset', () => {
    expect(snapZoom(0.96)).toBe(1);
    expect(snapZoom(1.55)).toBe(1.5);
  });

  it('leaves zooms between presets alone', () => {
    expect(snapZoom(1.12)).toBe(1.12);
  });
});

describe('pinch', () => {
  it('ignores small finger wobble', () => {
    expect(pinchStartsZoom(200, 210)).toBe(false);
    expect(pinchStartsZoom(200, 190)).toBe(false);
    expect(pinchStartsZoom(200, 230)).toBe(true);
    expect(pinchStartsZoom(200, 170)).toBe(true);
  });

  it('zooms less than the fingers spread', () => {
    const zoom = pinchZoom(1, 100, 200);
    expect(zoom).toBeGreaterThan(1.4);
    expect(zoom).toBeLessThan(2);
  });

  it('is symmetric and returns to the start', () => {
    expect(pinchZoom(1, 100, 100)).toBe(1);
    expect(pinchZoom(1, 100, 150) * pinchZoom(1, 150, 100)).toBeCloseTo(1);
  });

  it('stays within the limits', () => {
    expect(pinchZoom(1, 10, 10000)).toBe(MAX_ZOOM);
    expect(pinchZoom(1, 10000, 10)).toBe(MIN_ZOOM);
  });
});

describe('fitZoom', () => {
  it('fits the limiting side', () => {
    expect(fitZoom({ width: 1000, height: 500 }, { width: 532, height: 1000 })).toBe(0.5);
  });

  it('allows zooming in to fit small maps', () => {
    expect(fitZoom({ width: 200, height: 200 }, { width: 432, height: 432 })).toBe(2);
  });
});

describe('wheelIntent', () => {
  it('recognises a trackpad pinch', () => {
    expect(wheelIntent({ deltaX: 0, deltaY: 3.2, deltaMode: 0, ctrlKey: true })).toBe('pinch');
  });

  it('recognises mouse wheel notches', () => {
    expect(wheelIntent({ deltaX: 0, deltaY: 100, deltaMode: 0, ctrlKey: false })).toBe('step');
    expect(wheelIntent({ deltaX: 0, deltaY: -166.7, deltaMode: 0, ctrlKey: false })).toBe('step');
    expect(wheelIntent({ deltaX: 0, deltaY: 3, deltaMode: 1, ctrlKey: false })).toBe('step');
  });

  it('pans on trackpad scrolling', () => {
    expect(wheelIntent({ deltaX: 0, deltaY: 4, deltaMode: 0, ctrlKey: false })).toBe('pan');
    expect(wheelIntent({ deltaX: 12, deltaY: 60, deltaMode: 0, ctrlKey: false })).toBe('pan');
  });
});

it('formats the zoom for the control', () => {
  expect(formatZoom(1)).toBe('100 %');
  expect(formatZoom(0.749)).toBe('75 %');
});
