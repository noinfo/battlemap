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

/** "A" → 0, "Z" → 25, "AA" → 26. Case-insensitive. Returns undefined for invalid input. */
export function columnIndex(label: string): number | undefined {
  if (!/^[a-z]+$/i.test(label)) return undefined;
  let n = 0;
  for (const ch of label.toUpperCase()) {
    n = n * 26 + (ch.charCodeAt(0) - 64);
  }
  return n - 1;
}

/** Cell → "C7". */
export function formatCell(cell: Cell): string {
  return `${columnLabel(cell.col)}${cell.row + 1}`;
}

/** "C7" / "c7" → { col: 2, row: 6 }. Returns undefined for invalid input. */
export function parseCell(text: string): Cell | undefined {
  const match = /^\s*([a-z]+)\s*(\d+)\s*$/i.exec(text);
  if (!match) return undefined;
  const col = columnIndex(match[1]!);
  const row = Number(match[2]) - 1;
  if (col === undefined || row < 0) return undefined;
  return { col, row };
}

export interface PathParseResult {
  cells: Cell[];
  /** Tokens that could not be parsed, in input order. */
  invalid: string[];
}

/** "C4 D5, E5" → cells; separators may be spaces, commas, semicolons or arrows. */
export function parsePath(text: string): PathParseResult {
  const parts = text
    .split(/[\s,;>→-]+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  const cells: Cell[] = [];
  const invalid: string[] = [];
  for (const part of parts) {
    const cell = parseCell(part);
    if (cell) cells.push(cell);
    else invalid.push(part);
  }
  return { cells, invalid };
}
