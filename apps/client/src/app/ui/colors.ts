export const TRANSPARENT = 'transparent';

/** "#rrggbb" → [r, g, b]; undefined for anything else (e.g. "transparent"). */
function rgb(color: string): [number, number, number] | undefined {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m) return undefined;
  const n = Number.parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Light backgrounds (white, yellow, transparent over the white map) need dark text/outlines. */
export function isLightColor(color: string): boolean {
  const c = rgb(color);
  if (!c) return true;
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.55;
}

/** Readable text colour on top of a background colour. */
export function textColorOn(background: string): string {
  return isLightColor(background) ? '#222222' : '#ffffff';
}

export function isHexColor(color: string): boolean {
  return rgb(color) !== undefined;
}
