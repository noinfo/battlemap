import { columnLabel, formatCell } from '@battlemap/shared';
import Konva from 'konva';

export const CELL = 50;
export const LABEL_MARGIN = 28;

/**
 * Grid with coordinates: letters across the top, numbers down the side, and a small,
 * subtle label (e.g. "C7") in the top-left corner of every square.
 */
export function createGridLayer(cols: number, rows: number): Konva.Layer {
  const layer = new Konva.Layer({ listening: false });
  const width = cols * CELL;
  const height = rows * CELL;
  layer.add(new Konva.Rect({ x: 0, y: 0, width, height, fill: '#ffffff' }));

  const line = { stroke: '#c9c2b4', strokeWidth: 1 };
  for (let c = 0; c <= cols; c++) {
    layer.add(new Konva.Line({ points: [c * CELL, 0, c * CELL, height], ...line }));
  }
  for (let r = 0; r <= rows; r++) {
    layer.add(new Konva.Line({ points: [0, r * CELL, width, r * CELL], ...line }));
  }

  const edgeLabel = { fontSize: 13, fill: '#6b6457', align: 'center', verticalAlign: 'middle' };
  for (let c = 0; c < cols; c++) {
    layer.add(
      new Konva.Text({
        x: c * CELL,
        y: -LABEL_MARGIN,
        width: CELL,
        height: LABEL_MARGIN,
        text: columnLabel(c),
        ...edgeLabel,
      }),
    );
  }
  for (let r = 0; r < rows; r++) {
    layer.add(
      new Konva.Text({
        x: -LABEL_MARGIN,
        y: r * CELL,
        width: LABEL_MARGIN,
        height: CELL,
        text: String(r + 1),
        ...edgeLabel,
      }),
    );
  }

  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      layer.add(
        new Konva.Text({
          x: c * CELL + 3,
          y: r * CELL + 3,
          text: formatCell({ col: c, row: r }),
          fontSize: 9,
          fill: '#c8c1b2',
          listening: false,
        }),
      );
    }
  }
  return layer;
}
