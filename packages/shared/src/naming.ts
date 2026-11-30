/** Splits "Goblin 12" into { base: "Goblin", number: 12 }; "Goblin" has number 0. */
export function splitNumberedName(name: string): { base: string; number: number } {
  const match = /^(.*?)\s*(\d+)$/.exec(name.trim());
  if (match && match[1]) return { base: match[1], number: Number(match[2]) };
  return { base: name.trim(), number: 0 };
}

/**
 * Name for a copy: the same base with the next free number.
 * "Rat" → "Rat 1" → "Rat 2"; copying "Rat 1" when "Rat 2" exists gives "Rat 3".
 * Comparison ignores case, so "rat" and "Rat 1" count as the same group.
 */
export function nextCopyName(name: string, existingNames: Iterable<string>): string {
  const { base } = splitNumberedName(name);
  if (!base) return name;
  const key = base.toLowerCase();
  let highest = 0;
  for (const existing of existingNames) {
    const parsed = splitNumberedName(existing);
    if (parsed.base.toLowerCase() === key) highest = Math.max(highest, parsed.number);
  }
  return `${base} ${highest + 1}`;
}

/** Short label for a numbered copy, max 3 characters: "Rat 2" → "R2", "Rat 12" → "R12". */
export function copyLabel(label: string, copyName: string): string {
  const { number } = splitNumberedName(copyName);
  const first = label.trim().charAt(0).toUpperCase();
  const candidate = `${first}${number}`;
  return number > 0 && first && candidate.length <= 3 ? candidate : label;
}
