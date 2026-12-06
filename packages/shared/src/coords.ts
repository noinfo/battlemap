/**
 * Grid coordinates: letters for columns (A, B, … Z, AA, AB, …), numbers for rows (1-based).
 * Internally columns and rows are 0-based integers.
 */

export interface Cell {
  col: number;
  row: number;
}

/** 0 → "A", 25 → "Z", 26 → "AA" (spreadsheet style). */
export function columnLabel(col: number): string {
  if (!Number.isInteger(col) || col < 0) {
    throw new RangeError(`Invalid column index: ${col}`);
  }
  let label = '';
  let n = col + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    label = String.fromCharCode(65 + rem) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}

/** Cell → "C7". */
export function formatCell(cell: Cell): string {
  return `${columnLabel(cell.col)}${cell.row + 1}`;
}
