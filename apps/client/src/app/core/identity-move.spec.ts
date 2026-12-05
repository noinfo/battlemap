import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { DOC_KEYS, type PlayerIdentity, type Stroke, type Token } from '@battlemap/shared';
import { moveIdentity } from './identity-move';

const token = (id: string, ownerId?: string): Token => ({
  id,
  col: 0,
  row: 0,
  size: 1,
  label: id,
  color: '#000000',
  ownerId,
});
const stroke = (id: string, authorId: string): Stroke => ({
  id,
  points: [0, 0, 1, 1],
  color: '#000000',
  width: 3,
  authorId,
  createdAt: 0,
});

describe('moveIdentity', () => {
  it('moves two old device ids into the same person, outside undo', () => {
    const doc = new Y.Doc();
    const tokens = doc.getMap<Token>(DOC_KEYS.tokens);
    const strokes = doc.getMap<Stroke>(DOC_KEYS.strokes);
    const players = doc.getMap<PlayerIdentity>(DOC_KEYS.players);
    tokens.set('laptop-token', token('laptop-token', 'old-laptop'));
    tokens.set('phone-token', token('phone-token', 'old-phone'));
    tokens.set('goblin', token('goblin'));
    tokens.set('bo-token', token('bo-token', 'bo'));
    strokes.set('line', stroke('line', 'old-phone'));
    players.set('old-laptop', { id: 'old-laptop', name: 'Thorin', color: '#e4572e' });
    players.set('old-phone', { id: 'old-phone', name: 'Ana phone', color: '#4caf50' });
    const undo = new Y.UndoManager([tokens, strokes]);

    const ana = { id: 'p_ana', name: 'Ana', color: '#29a3d6', personName: 'Ana' };
    expect(moveIdentity(doc, 'old-laptop', ana)).toBe(1);
    expect(moveIdentity(doc, 'old-phone', ana)).toBe(2);

    expect(tokens.get('laptop-token')?.ownerId).toBe('p_ana');
    expect(tokens.get('phone-token')?.ownerId).toBe('p_ana');
    expect(strokes.get('line')?.authorId).toBe('p_ana');
    expect(tokens.get('goblin')?.ownerId).toBeUndefined();
    expect(tokens.get('bo-token')?.ownerId).toBe('bo');
    // The first device's entry is kept (name, colour) and gets the person's name.
    expect(players.get('p_ana')).toEqual({
      id: 'p_ana',
      name: 'Thorin',
      color: '#e4572e',
      personName: 'Ana',
    });
    expect([...players.keys()]).toEqual(['p_ana']);
    expect(undo.undoStack.length).toBe(0);
  });

  it("never takes over another invited person's identity", () => {
    const doc = new Y.Doc();
    const tokens = doc.getMap<Token>(DOC_KEYS.tokens);
    const players = doc.getMap<PlayerIdentity>(DOC_KEYS.players);
    tokens.set('fabian-token', token('fabian-token', 'p_fabian'));
    const fabian = { id: 'p_fabian', name: 'GM', color: '#000000', personName: 'Fabian' };
    players.set('p_fabian', fabian);
    const julia = { id: 'p_julia', name: 'Julia', color: '#29a3d6', personName: 'Julia' };

    expect(moveIdentity(doc, 'p_fabian', julia)).toBe(0);
    expect(tokens.get('fabian-token')?.ownerId).toBe('p_fabian');
    expect(players.get('p_fabian')).toEqual(fabian);
  });

  it('does nothing when the id is already the person', () => {
    const doc = new Y.Doc();
    doc.getMap<Token>(DOC_KEYS.tokens).set('t', token('t', 'p_ana'));
    expect(moveIdentity(doc, 'p_ana', { id: 'p_ana', name: 'Ana', color: '#000' })).toBe(0);
  });
});
