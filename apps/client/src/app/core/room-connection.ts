import { computed, signal } from '@angular/core';
import {
  clampGridSize,
  copyLabel,
  nextCopyName,
  DOC_KEYS,
  type GridSize,
  type InitiativeEntry,
  YJS_PATH,
  type PlayerIdentity,
  type PresenceState,
  type Stroke,
  type Token,
} from '@battlemap/shared';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';
import { randomId } from './ids';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

/** An initiative entry as shown in the list (token data resolved). */
export interface InitiativeRow {
  entry: InitiativeEntry;
  token?: Token;
  name: string;
  color: string;
  image?: string;
}

export interface Peer extends PresenceState {
  clientId: number;
  isMe: boolean;
}

/**
 * One live connection to a room: the shared Yjs document, the WebSocket provider and
 * Angular signals derived from both. Reconnects are handled by y-websocket (exponential
 * backoff); we additionally reconnect immediately when the tab becomes visible or the
 * device comes back online, which matters on phones.
 *
 * All local edits go through `doc.transact` without an origin, so the UndoManager tracks
 * them; remote changes (origin = provider) are never undone by someone else's undo.
 */
export class RoomConnection {
  readonly doc = new Y.Doc();
  readonly tokensMap = this.doc.getMap<Token>(DOC_KEYS.tokens);
  readonly strokesMap = this.doc.getMap<Stroke>(DOC_KEYS.strokes);
  readonly playersMap = this.doc.getMap<PlayerIdentity>(DOC_KEYS.players);
  readonly settingsMap = this.doc.getMap<unknown>(DOC_KEYS.settings);
  readonly initiativeMap = this.doc.getMap<unknown>(DOC_KEYS.initiative);
  private readonly provider: WebsocketProvider;
  private readonly undoManager: Y.UndoManager;

  readonly status = signal<ConnectionStatus>('connecting');
  /** True once the initial state has arrived from the server. */
  readonly synced = signal(false);
  readonly tokens = signal<Token[]>([]);
  readonly strokes = signal<Stroke[]>([]);
  readonly players = signal<PlayerIdentity[]>([]);
  /** Map size in squares (GM setting, shared). */
  readonly grid = signal<GridSize>(clampGridSize(undefined));
  readonly peers = signal<Peer[]>([]);
  readonly isGm = signal(false);
  private readonly initiativeState = signal<{
    entries: InitiativeEntry[];
    currentId: string | null;
    round: number;
  }>({ entries: [], currentId: null, round: 0 });
  /** Initiative order with token names/pictures; entries of deleted tokens are left out. */
  readonly initiative = computed<InitiativeRow[]>(() => {
    const tokens = new Map(this.tokens().map((t) => [t.id, t]));
    return this.initiativeState().entries.flatMap((entry): InitiativeRow[] => {
      if (entry.tokenId) {
        const token = tokens.get(entry.tokenId);
        if (!token) return [];
        return [
          { entry, token, name: token.name || token.label, color: token.color, image: token.image },
        ];
      }
      return [{ entry, name: entry.label ?? '?', color: '#9e9e9e' }];
    });
  });
  readonly currentTurnId = computed(() => {
    const id = this.initiativeState().currentId;
    return this.initiative().some((r) => r.entry.id === id) ? id : null;
  });
  readonly currentTurnTokenId = computed(
    () => this.initiative().find((r) => r.entry.id === this.currentTurnId())?.entry.tokenId,
  );
  readonly round = computed(() => this.initiativeState().round);
  /** Tokens on the map that are not in the initiative list yet. */
  readonly tokensNotInInitiative = computed(() => {
    const listed = new Set(this.initiative().map((r) => r.entry.tokenId));
    return this.tokens()
      .filter((t) => !listed.has(t.id))
      .sort((a, b) =>
        (a.name || a.label).localeCompare(b.name || b.label, undefined, { numeric: true }),
      );
  });
  readonly canUndo = signal(false);
  readonly canRedo = signal(false);

  readonly onlinePlayers = computed(() => {
    const seen = new Map<string, Peer>();
    for (const peer of this.peers()) {
      const existing = seen.get(peer.user.id);
      // Same player on two devices: show as GM if either device is logged in as GM.
      seen.set(peer.user.id, existing?.isGm ? existing : peer);
    }
    return [...seen.values()];
  });

  private readonly cleanups: (() => void)[] = [];

  constructor(
    readonly roomId: string,
    readonly me: PlayerIdentity,
    gm: boolean,
  ) {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.provider = new WebsocketProvider(
      `${protocol}//${location.host}${YJS_PATH}`,
      roomId,
      this.doc,
      { maxBackoffTime: 5000 },
    );

    this.provider.on('status', ({ status }) => this.status.set(status));
    this.provider.on('sync', (isSynced) => {
      this.synced.set(isSynced);
      // Register (or update) ourselves in the room's player list once we have the room state.
      if (isSynced) this.registerPlayer();
    });

    this.observeMap(this.tokensMap, (values) => this.tokens.set(values));
    this.observeMap(this.strokesMap, (values) =>
      this.strokes.set(values.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))),
    );
    this.observeMap(this.playersMap, (values) => this.players.set(values));
    const updateGrid = () => {
      const next = clampGridSize(this.settingsMap.get('grid') as Partial<GridSize> | undefined);
      const current = this.grid();
      if (next.cols !== current.cols || next.rows !== current.rows) this.grid.set(next);
    };
    this.settingsMap.observe(updateGrid);
    updateGrid();
    const updateInitiative = () => {
      const entries = this.initiativeMap.get('entries');
      const currentId = this.initiativeMap.get('currentId');
      const round = this.initiativeMap.get('round');
      this.initiativeState.set({
        entries: Array.isArray(entries) ? (entries as InitiativeEntry[]) : [],
        currentId: typeof currentId === 'string' ? currentId : null,
        round: typeof round === 'number' ? round : 0,
      });
    };
    this.initiativeMap.observe(updateInitiative);
    updateInitiative();

    this.undoManager = new Y.UndoManager(
      [this.tokensMap, this.strokesMap, this.settingsMap, this.initiativeMap],
      {
        captureTimeout: 400,
      },
    );
    const updateUndoState = () => {
      this.canUndo.set(this.undoManager.undoStack.length > 0);
      this.canRedo.set(this.undoManager.redoStack.length > 0);
    };
    for (const event of ['stack-item-added', 'stack-item-popped', 'stack-cleared'] as const) {
      this.undoManager.on(event, updateUndoState);
    }

    const awareness = this.provider.awareness;
    const updatePeers = () => {
      const peers: Peer[] = [];
      awareness.getStates().forEach((state, clientId) => {
        const presence = state as Partial<PresenceState>;
        if (presence.user) {
          peers.push({
            ...(presence as PresenceState),
            clientId,
            isMe: clientId === this.doc.clientID,
          });
        }
      });
      this.peers.set(peers);
    };
    awareness.on('change', updatePeers);
    awareness.setLocalStateField('user', me);
    this.setGm(gm);
    updatePeers();

    const reconnectNow = () => {
      // While waiting for the next backoff attempt there is no socket; connect() retries at once.
      if (document.visibilityState === 'visible' && this.provider.ws === null) {
        this.provider.connect();
      }
    };
    document.addEventListener('visibilitychange', reconnectNow);
    window.addEventListener('online', reconnectNow);
    this.cleanups.push(() => {
      document.removeEventListener('visibilitychange', reconnectNow);
      window.removeEventListener('online', reconnectNow);
    });
  }

  private observeMap<T>(map: Y.Map<T>, set: (values: T[]) => void): void {
    const update = () => set([...map.values()]);
    map.observe(update);
    update();
  }

  private registerPlayer(): void {
    const known = this.playersMap.get(this.me.id);
    if (!known || known.name !== this.me.name || known.color !== this.me.color) {
      // Not part of undo history: use an origin the UndoManager doesn't track.
      this.doc.transact(() => this.playersMap.set(this.me.id, this.me), 'system');
    }
  }

  setGm(isGm: boolean): void {
    this.isGm.set(isGm);
    this.provider.awareness.setLocalStateField('isGm', isGm);
  }

  /* ---------- presence ---------- */

  /** Live drag position, shown to others while the mouse/finger is still down. */
  setDrag(drag: PresenceState['drag']): void {
    this.provider.awareness.setLocalStateField('drag', drag ?? null);
  }

  /** Line being drawn right now, shown to others before it is committed. */
  setDrawing(drawing: PresenceState['drawing']): void {
    this.provider.awareness.setLocalStateField('drawing', drawing ?? null);
  }

  /* ---------- undo ---------- */

  undo(): void {
    this.undoManager.undo();
  }

  redo(): void {
    this.undoManager.redo();
  }

  /* ---------- tokens ---------- */

  canEdit(token: Token): boolean {
    return this.isGm() || token.ownerId === this.me.id;
  }

  moveToken(id: string, col: number, row: number): void {
    const token = this.tokensMap.get(id);
    if (token && (token.col !== col || token.row !== row)) {
      this.doc.transact(() => this.tokensMap.set(id, { ...token, col, row }));
    }
  }

  /** Creates a token on the first free square that fits it. */
  createToken(draft: Omit<Token, 'id' | 'col' | 'row'>): Token {
    const token: Token = { ...draft, id: randomId(), ...this.firstFreeCell(draft.size) };
    this.doc.transact(() => this.tokensMap.set(token.id, token));
    return token;
  }

  updateToken(id: string, changes: Partial<Omit<Token, 'id'>>): void {
    const token = this.tokensMap.get(id);
    if (!token) return;
    const next: Token = { ...token, ...changes };
    // Keep it on the board when it grows.
    const grid = this.grid();
    next.col = Math.max(0, Math.min(next.col, grid.cols - next.size));
    next.row = Math.max(0, Math.min(next.row, grid.rows - next.size));
    for (const key of Object.keys(next) as (keyof Token)[]) {
      if (next[key] === undefined) delete next[key];
    }
    this.doc.transact(() => this.tokensMap.set(id, next));
  }

  /**
   * Copy a token (e.g. more rats or summons): next free number in the name ("Rat" → "Rat 1"),
   * placed on the nearest free square next to the original. Same owner, size, colour, picture.
   */
  cloneToken(id: string): Token | undefined {
    const original = this.tokensMap.get(id);
    if (!original) return undefined;
    const baseName = original.name?.trim() || original.label;
    const name = nextCopyName(
      baseName,
      this.tokens().map((t) => t.name?.trim() || t.label),
    );
    const copy: Token = {
      ...original,
      id: randomId(),
      name,
      label: copyLabel(original.label, name),
      ...this.nearestFreeCell(original),
    };
    this.doc.transact(() => this.tokensMap.set(copy.id, copy));
    return copy;
  }

  deleteToken(id: string): void {
    this.doc.transact(() => this.tokensMap.delete(id));
  }

  /** Returns a check whether a token of `size` fits at a position without overlapping. */
  private fitChecker(size: number): (col: number, row: number) => boolean {
    const occupied = new Set<string>();
    for (const t of this.tokens()) {
      for (let c = t.col; c < t.col + t.size; c++) {
        for (let r = t.row; r < t.row + t.size; r++) occupied.add(`${c}:${r}`);
      }
    }
    const grid = this.grid();
    return (col, row) => {
      if (col < 0 || row < 0 || col + size > grid.cols || row + size > grid.rows) return false;
      for (let c = col; c < col + size; c++) {
        for (let r = row; r < row + size; r++) if (occupied.has(`${c}:${r}`)) return false;
      }
      return true;
    };
  }

  /** Free position closest to a token (ring by ring around it); falls back to its own spot. */
  private nearestFreeCell(origin: Token): { col: number; row: number } {
    const fits = this.fitChecker(origin.size);
    const grid = this.grid();
    const maxRadius = Math.max(grid.cols, grid.rows);
    for (let radius = 1; radius <= maxRadius; radius++) {
      let best: { col: number; row: number; dist: number } | undefined;
      for (let dc = -radius; dc <= radius; dc++) {
        for (let dr = -radius; dr <= radius; dr++) {
          if (Math.max(Math.abs(dc), Math.abs(dr)) !== radius) continue;
          // Step by the token's size so copies line up next to each other.
          const col = origin.col + dc * origin.size;
          const row = origin.row + dr * origin.size;
          // Ties: same row before other rows, right before left, below before above.
          const dist =
            Math.hypot(dc, dr) +
            (dr !== 0 ? 0.01 : 0) +
            (dc < 0 ? 0.001 : 0) +
            (dr < 0 ? 0.0001 : 0);
          if (fits(col, row) && (!best || dist < best.dist)) best = { col, row, dist };
        }
      }
      if (best) return { col: best.col, row: best.row };
    }
    return this.firstFreeCell(origin.size);
  }

  /** Top-left-most position where a token of this size fits without overlapping (row by row). */
  private firstFreeCell(size = 1): { col: number; row: number } {
    const fits = this.fitChecker(size);
    const grid = this.grid();
    for (let row = 0; row <= grid.rows - size; row++) {
      for (let col = 0; col <= grid.cols - size; col++) {
        if (fits(col, row)) return { col, row };
      }
    }
    return { col: 0, row: 0 };
  }

  /** Tokens that would end up (partly) outside a map of the given size. */
  tokensOutside(size: GridSize): Token[] {
    return this.tokens().filter((t) => t.col + t.size > size.cols || t.row + t.size > size.rows);
  }

  /**
   * GM: change the map size. Tokens that would be outside are moved to the nearest edge.
   * One undo step reverts both.
   */
  setGridSize(size: GridSize): void {
    const next = clampGridSize(size);
    this.doc.transact(() => {
      this.settingsMap.set('grid', next);
      for (const t of this.tokensOutside(next)) {
        const fitSize = Math.min(t.size, next.cols, next.rows);
        this.tokensMap.set(t.id, {
          ...t,
          size: fitSize,
          col: Math.max(0, Math.min(t.col, next.cols - fitSize)),
          row: Math.max(0, Math.min(t.row, next.rows - fitSize)),
        });
      }
    });
  }

  playerName(playerId: string | undefined): string | undefined {
    if (!playerId) return undefined;
    return this.playersMap.get(playerId)?.name;
  }

  /* ---------- initiative ---------- */

  /** Writes the list (only entries still shown), current turn and round in one step. */
  private writeInitiative(
    entries: InitiativeEntry[],
    currentId: string | null = this.currentTurnId(),
    round: number = this.round(),
  ): void {
    this.doc.transact(() => {
      this.initiativeMap.set('entries', entries);
      this.initiativeMap.set('currentId', currentId);
      this.initiativeMap.set('round', round);
    });
  }

  private visibleEntries(): InitiativeEntry[] {
    return this.initiative().map((r) => r.entry);
  }

  addTokensToInitiative(tokenIds: string[]): void {
    if (tokenIds.length === 0) return;
    const added = tokenIds.map((tokenId) => ({ id: randomId(), tokenId }));
    this.writeInitiative([...this.visibleEntries(), ...added]);
  }

  addAllTokensToInitiative(): void {
    this.addTokensToInitiative(this.tokensNotInInitiative().map((t) => t.id));
  }

  addInitiativeLabel(label: string): void {
    const text = label.trim();
    if (!text) return;
    this.writeInitiative([...this.visibleEntries(), { id: randomId(), label: text.slice(0, 40) }]);
  }

  moveInitiativeEntry(from: number, to: number): void {
    const entries = [...this.visibleEntries()];
    if (from === to || from < 0 || from >= entries.length) return;
    const [moved] = entries.splice(from, 1);
    entries.splice(Math.max(0, Math.min(to, entries.length)), 0, moved!);
    this.writeInitiative(entries);
  }

  removeInitiativeEntry(id: string): void {
    const entries = this.visibleEntries();
    const index = entries.findIndex((e) => e.id === id);
    if (index < 0) return;
    const rest = entries.filter((e) => e.id !== id);
    // Removing whoever has the turn passes it on to the next one in line.
    let current = this.currentTurnId();
    if (current === id) current = rest.length ? rest[index % rest.length]!.id : null;
    this.writeInitiative(rest, current);
  }

  setCurrentTurn(id: string): void {
    this.writeInitiative(this.visibleEntries(), id, Math.max(1, this.round()));
  }

  nextTurn(): void {
    const entries = this.visibleEntries();
    if (entries.length === 0) return;
    const index = entries.findIndex((e) => e.id === this.currentTurnId());
    if (index < 0) {
      this.writeInitiative(entries, entries[0]!.id, Math.max(1, this.round()));
    } else if (index === entries.length - 1) {
      this.writeInitiative(entries, entries[0]!.id, this.round() + 1);
    } else {
      this.writeInitiative(entries, entries[index + 1]!.id);
    }
  }

  previousTurn(): void {
    const entries = this.visibleEntries();
    if (entries.length === 0) return;
    const index = entries.findIndex((e) => e.id === this.currentTurnId());
    if (index <= 0) {
      this.writeInitiative(entries, entries[entries.length - 1]!.id, Math.max(1, this.round() - 1));
    } else {
      this.writeInitiative(entries, entries[index - 1]!.id);
    }
  }

  clearInitiative(): void {
    this.writeInitiative([], null, 0);
  }

  /* ---------- drawing ---------- */

  addStroke(stroke: Omit<Stroke, 'id' | 'authorId' | 'createdAt'>): void {
    const full: Stroke = { ...stroke, id: randomId(), authorId: this.me.id, createdAt: Date.now() };
    this.doc.transact(() => this.strokesMap.set(full.id, full));
  }

  deleteStrokes(ids: string[]): void {
    if (ids.length === 0) return;
    this.doc.transact(() => ids.forEach((id) => this.strokesMap.delete(id)));
  }

  /** GM: wipe the whole board (undoable). */
  clearStrokes(): void {
    this.deleteStrokes([...this.strokesMap.keys()]);
  }

  destroy(): void {
    this.cleanups.forEach((fn) => fn());
    this.undoManager.destroy();
    this.provider.destroy();
    this.doc.destroy();
  }
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[1]![0]!).toUpperCase();
}
