import { columnLabel, DEFAULT_GRID_STYLE, formatCell, type GridStyle } from '@battlemap/shared';
import Konva from 'konva';

export const CELL = 50;
export const LABEL_MARGIN = 28;

/**
 * Grid with coordinates: letters across the top, numbers down the side, and a small,
 * subtle label (e.g. "C7") in the top-left corner of every square.
 */
export function createGridLayer(
  cols: number,
  rows: number,
  style: GridStyle = DEFAULT_GRID_STYLE,
  /** With a background picture the squares are see-through (no white paper). */
  overPicture = false,
): Konva.Layer {
  const layer = new Konva.Layer({ listening: false });
  const width = cols * CELL;
  const height = rows * CELL;
  if (!overPicture) layer.add(new Konva.Rect({ x: 0, y: 0, width, height, fill: '#ffffff' }));

  const lines = new Konva.Group({ opacity: style.opacity });
  layer.add(lines);
  const line = { stroke: style.color, strokeWidth: 1 };
  for (let c = 0; c <= cols; c++) {
    lines.add(new Konva.Line({ points: [c * CELL, 0, c * CELL, height], ...line }));
  }
  for (let r = 0; r <= rows; r++) {
    lines.add(new Konva.Line({ points: [0, r * CELL, width, r * CELL], ...line }));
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

  // Square labels follow the grid's look (hidden grid = hidden labels).
  const isDefault = style.color === DEFAULT_GRID_STYLE.color;
  const cellLabels = new Konva.Group({ opacity: isDefault ? style.opacity : style.opacity * 0.8 });
  layer.add(cellLabels);
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      cellLabels.add(
        new Konva.Text({
          x: c * CELL + 3,
          y: r * CELL + 3,
          text: formatCell({ col: c, row: r }),
          fontSize: 9,
          fill: isDefault ? '#c8c1b2' : style.color,
          listening: false,
        }),
      );
    }
  }
  return layer;
}
