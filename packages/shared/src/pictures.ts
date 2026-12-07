import type { Token } from './model.js';

/**
 * A token picture uploaded in this room (D22). Kept after its token is gone, so the group can
 * use it again on the next map. Stored in `doc.getMap('pictures')` under the picture's URL.
 */
export interface TokenPicture {
  /** PlayerIdentity.id of who uploaded it. */
  by: string;
  /** Uploaded while being GM: such pictures are only offered to GMs (enemies, surprises). */
  gm?: boolean;
  /** Upload time (ms), newest first in the list. */
  at: number;
}

/**
 * The pictures offered for a token: your own first, then everyone else's, newest first.
 * Players don't get the GM's pictures, except those on their own tokens. Pictures on tokens
 * from before the list existed count as the owner's (no owner = the GM's).
 */
export function pictureChoices(
  pictures: Iterable<[string, unknown]>,
  tokens: readonly Token[],
  meId: string,
  isGm: boolean,
): { mine: string[]; others: string[] } {
  const known = new Map<string, TokenPicture>();
  for (const [url, value] of pictures) {
    const p = value as Partial<TokenPicture> | undefined;
    if (typeof p?.by === 'string') known.set(url, { by: p.by, gm: p.gm === true, at: p.at ?? 0 });
  }
  const onMyToken = new Set<string>();
  for (const t of tokens) {
    if (!t.image) continue;
    if (t.ownerId === meId) onMyToken.add(t.image);
    if (!known.has(t.image)) known.set(t.image, { by: t.ownerId ?? '', gm: !t.ownerId, at: 0 });
  }
  const sorted = [...known].sort((a, b) => b[1].at - a[1].at);
  const mine = sorted.filter(([url, p]) => p.by === meId || onMyToken.has(url));
  const others = sorted.filter(([url, p]) => !mine.some(([m]) => m === url) && (isGm || !p.gm));
  return { mine: mine.map(([url]) => url), others: others.map(([url]) => url) };
}
