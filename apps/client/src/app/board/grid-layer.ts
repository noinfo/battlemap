import { columnLabel, DEFAULT_GRID_STYLE, formatCell, type GridStyle } from '@battlemap/shared';
import Konva from 'konva';

export const CELL = 50;
export const LABEL_MARGIN = 28;

/**
 * Grid with coordinates: letters across the top, numbers down the side, and a small,
 * subtle label (e.g. "C7") in the top-left corner of every square.
 */
export function createGrid(
  cols: number,
  rows: number,
  style: GridStyle = DEFAULT_GRID_STYLE,
  /** With a background picture the squares are see-through (no white paper). */
  overPicture = false,
): Konva.Group {
  // Drawn into the background layer, right above the map picture (keeps Konva at 5 layers).
  const layer = new Konva.Group({ listening: false });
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

  // Square labels. On plain paper they're a subtle grey. Over a map picture the background can be
  // anything, so each label sits on a small dark, see-through pill with white letters – readable
  // on light and dark areas alike – and stays visible even when the grid lines are faint
  // (0 % hides the labels too, like the grid).
  const isDefault = style.color === DEFAULT_GRID_STYLE.color;
  const labelOpacity = overPicture
    ? style.opacity > 0
      ? 1
      : 0
    : isDefault
      ? style.opacity
      : style.opacity * 0.8;
  const cellLabels = new Konva.Group({ opacity: labelOpacity, listening: false });
  layer.add(cellLabels);
  if (labelOpacity > 0) {
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        const text = formatCell({ col: c, row: r });
        if (overPicture) {
          const label = new Konva.Label({ x: c * CELL + 2, y: r * CELL + 2, listening: false });
          label.add(
            new Konva.Tag({ fill: 'rgba(15, 15, 15, 0.55)', cornerRadius: 3, listening: false }),
            new Konva.Text({
              text,
              fontSize: 9,
              padding: 2,
              fill: '#ffffff',
              listening: false,
              perfectDrawEnabled: false,
            }),
          );
          cellLabels.add(label);
        } else {
          cellLabels.add(
            new Konva.Text({
              x: c * CELL + 3,
              y: r * CELL + 3,
              text,
              fontSize: 9,
              fill: isDefault ? '#c8c1b2' : style.color,
              listening: false,
              perfectDrawEnabled: false,
            }),
          );
        }
      }
    }
  }
  return layer;
}
