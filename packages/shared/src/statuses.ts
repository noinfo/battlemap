/**
 * Token statuses (D21): short free-text reminders such as "Prone" or "Flying", no rules behind
 * them. Cleaned everywhere they are written or read, since any client can write the document.
 */

export const MAX_STATUSES = 5;
export const STATUS_MAX_LENGTH = 24;
/** Offered as one-tap suggestions after the statuses already used in the room. */
export const COMMON_STATUSES = ['Prone', 'Unconscious', 'Flying', 'Invisible', 'Concentrating'];

const key = (status: string) => status.toLocaleLowerCase();

/** Trimmed, single spaces, at most 24 characters; no empty or duplicate entries (any case); at most 5. */
export function cleanStatuses(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const status = item.replace(/\s+/g, ' ').trim().slice(0, STATUS_MAX_LENGTH).trim();
    if (!status || seen.has(key(status))) continue;
    seen.add(key(status));
    out.push(status);
    if (out.length === MAX_STATUSES) break;
  }
  return out;
}

/**
 * Suggestions for a token: statuses used on the room's tokens first (most used first), then the
 * common ones; without the token's own statuses.
 */
export function statusSuggestions(roomStatuses: unknown[], current: string[]): string[] {
  const counts = new Map<string, { status: string; count: number }>();
  for (const list of roomStatuses) {
    for (const status of cleanStatuses(list)) {
      const entry = counts.get(key(status));
      if (entry) entry.count++;
      else counts.set(key(status), { status, count: 1 });
    }
  }
  const used = [...counts.values()].sort((a, b) => b.count - a.count).map((e) => e.status);
  const taken = new Set(current.map(key));
  const out: string[] = [];
  for (const status of [...used, ...COMMON_STATUSES]) {
    if (taken.has(key(status))) continue;
    taken.add(key(status));
    out.push(status);
  }
  return out;
}

/** The pill on the map: the first status, plus how many more ("Prone +2"). */
export function statusPillText(statuses: string[]): string {
  const [first, ...rest] = statuses;
  if (!first) return '';
  return rest.length ? `${first} +${rest.length}` : first;
}
