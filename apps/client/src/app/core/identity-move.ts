import * as Y from 'yjs';
import { DOC_KEYS, type PlayerIdentity, type Stroke, type Token } from '@battlemap/shared';

/** Transaction origin the UndoManager doesn't track: the move is not part of anyone's undo. */
export const SYSTEM_ORIGIN = 'system';

/**
 * Moves what an old device identity (a random id from before invites) owns to the signed-in
 * person (D20): tokens' ownerId, drawings' authorId, and the players entry (unless the person
 * already has one in this room). One transaction, outside the undo history.
 * Returns how many tokens and drawings changed owner.
 */
export function moveIdentity(doc: Y.Doc, oldId: string, person: PlayerIdentity): number {
  if (oldId === person.id) return 0;
  const players = doc.getMap<PlayerIdentity>(DOC_KEYS.players);
  // Another invited person's identity is never taken over, only a device's own old one.
  if (players.get(oldId)?.personName) return 0;
  const tokens = doc.getMap<Token>(DOC_KEYS.tokens);
  const strokes = doc.getMap<Stroke>(DOC_KEYS.strokes);
  let moved = 0;
  doc.transact(() => {
    for (const [id, token] of tokens) {
      if (token.ownerId !== oldId) continue;
      tokens.set(id, { ...token, ownerId: person.id });
      moved++;
    }
    for (const [id, stroke] of strokes) {
      if (stroke.authorId !== oldId) continue;
      strokes.set(id, { ...stroke, authorId: person.id });
      moved++;
    }
    const old = players.get(oldId);
    if (old && !players.has(person.id)) {
      players.set(person.id, { ...old, id: person.id, personName: person.personName });
    }
    players.delete(oldId);
  }, SYSTEM_ORIGIN);
  return moved;
}
