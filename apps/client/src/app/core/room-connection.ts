import { computed, signal } from '@angular/core';
import {
  clampGridSize,
  cleanStatuses,
  copyLabel,
  DEFAULT_SCENE_ID,
  defaultScene,
  resolveActiveSceneId,
  resolveScenes,
  sanitizeScene,
  sceneOf,
  type Scene,
  nextCopyName,
  DOC_KEYS,
  type GridSize,
  type InitiativeEntry,
  YJS_PATH,
  type PlayerIdentity,
  type PresenceState,
  type Ping,
  PING_DURATION_MS,
  type Stroke,
  type Token,
  type TokenPicture,
  type FogMark,
  type FogMode,
  type FogShape,
  fogChecker,
  tokenRevealed,
  sanitizeFogMark,
  sortFogMarks,
} from '@battlemap/shared';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';
import { CELL } from '../board/grid-layer';
import { reloadIfAccessEnded } from './api';
import { randomId } from './ids';
import { moveIdentity, SYSTEM_ORIGIN } from './identity-move';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

/** An initiative entry as shown in the list (token data resolved). */
export interface InitiativeRow {
  entry: InitiativeEntry;
  token?: Token;
  name: string;
  color: string;
  image?: string;
}

export interface ConnectionOptions {
  /** Rejoining: take name and colour from the room's players entry if there is one (D20). */
  adopt?: boolean;
  /** An old device identity whose tokens and drawings move to `me` (D20). */
  moveFrom?: string;
  /** Name or colour changed on another device of the same person. */
  onIdentity?: (me: PlayerIdentity) => void;
  /** After moving an old identity: how many tokens and drawings changed owner. */
  onMoved?: (count: number) => void;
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
  readonly scenesMap = this.doc.getMap<Scene>(DOC_KEYS.scenes);
  readonly fogMap = this.doc.getMap<FogMark>(DOC_KEYS.fog);
  readonly picturesMap = this.doc.getMap<TokenPicture>(DOC_KEYS.pictures);
  private readonly provider: WebsocketProvider;
  private readonly undoManager: Y.UndoManager;

  readonly status = signal<ConnectionStatus>('connecting');
  /** True once the initial state has arrived from the server. */
  readonly synced = signal(false);
  /** Tokens and drawings of all scenes. */
  readonly allTokens = signal<Token[]>([]);
  readonly allStrokes = signal<Stroke[]>([]);
  /** Fog marks of all scenes, oldest first. */
  readonly allFog = signal<FogMark[]>([]);
  readonly players = signal<PlayerIdentity[]>([]);
  /** Token pictures uploaded in this room, by URL (D22). */
  readonly pictures = signal<[string, TokenPicture][]>([]);

  /* ---------- scenes ---------- */
  private readonly storedScenes = signal<Scene[]>([]);
  private readonly settings = signal<{ legacyGrid: unknown; activeSceneId: unknown }>({
    legacyGrid: undefined,
    activeSceneId: undefined,
  });
  /** All scenes, oldest first (old rooms: just "Map 1"). */
  readonly scenes = computed(() =>
    resolveScenes(this.storedScenes(), this.settings().legacyGrid as Partial<GridSize>),
  );
  /** The scene everyone sees. */
  readonly activeSceneId = computed(() =>
    resolveActiveSceneId(this.scenes(), this.settings().activeSceneId),
  );
  /** GM only, local: a scene the GM is preparing while players still see the active one. */
  private readonly previewSceneId = signal<string | null>(null);
  /** The scene shown on this device. */
  readonly viewSceneId = computed(() => {
    const preview = this.previewSceneId();
    return this.isGm() && preview && this.scenes().some((s) => s.id === preview)
      ? preview
      : this.activeSceneId();
  });
  readonly isPreviewing = computed(() => this.viewSceneId() !== this.activeSceneId());
  readonly scene = computed<Scene>(
    () => this.scenes().find((s) => s.id === this.viewSceneId()) ?? defaultScene(),
  );
  readonly activeScene = computed<Scene>(
    () => this.scenes().find((s) => s.id === this.activeSceneId()) ?? defaultScene(),
  );
  /** Map size of the shown scene, in squares. */
  readonly grid = computed<GridSize>(() => this.scene().grid, {
    equal: (a, b) => a.cols === b.cols && a.rows === b.rows,
  });
  /** Tokens and drawings of the shown scene. */
  readonly tokens = computed(() =>
    this.allTokens().filter((t) => sceneOf(t) === this.viewSceneId()),
  );
  readonly strokes = computed(() =>
    this.allStrokes().filter((s) => sceneOf(s) === this.viewSceneId()),
  );
  /** Fog of the shown scene: switched on? and its reveal/hide marks, oldest first. */
  readonly fogEnabled = computed(() => this.scene().fog === true);
  readonly fog = computed(() => this.allFog().filter((m) => sceneOf(m) === this.viewSceneId()));
  readonly peers = signal<Peer[]>([]);
  readonly isGm = signal(false);
  private readonly initiativeState = signal<{
    entries: InitiativeEntry[];
    currentId: string | null;
    round: number;
  }>({ entries: [], currentId: null, round: 0 });
  /** Initiative order with token names/pictures; entries of deleted tokens are left out. */
  readonly initiative = computed<InitiativeRow[]>(() => {
    const tokens = new Map(this.allTokens().map((t) => [t.id, t]));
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
  /**
   * Tokens on the shown map that players can't see: fog is on and no part is revealed.
   * Your own tokens never count (players always see theirs).
   */
  readonly tokensUnderFog = computed(() => {
    if (!this.fogEnabled()) return new Set<string>();
    const covered = fogChecker(this.fog());
    return new Set(
      this.tokens()
        .filter((t) => t.ownerId !== this.me.id && !tokenRevealed(t, covered, CELL))
        .map((t) => t.id),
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

  /** Who this device plays as. Name and colour follow the room's players entry (D20). */
  me: PlayerIdentity;
  /** True once our entry is in the room: from then on, the entry wins over `me`. */
  private registered: boolean;

  constructor(
    readonly roomId: string,
    me: PlayerIdentity,
    gm: boolean,
    private options: ConnectionOptions = {},
  ) {
    this.me = me;
    this.registered = options.adopt ?? false;
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.provider = new WebsocketProvider(
      `${protocol}//${location.host}${YJS_PATH}`,
      roomId,
      this.doc,
      { maxBackoffTime: 5000 },
    );

    this.provider.on('status', ({ status }) => this.status.set(status));
    // A closed or refused connection may mean the person's access ended (D20): then show the
    // server's "private" page instead of "Reconnecting…" forever.
    this.provider.on('connection-close', () => void reloadIfAccessEnded());
    this.provider.on('sync', (isSynced) => {
      this.synced.set(isSynced);
      // Register (or update) ourselves in the room's player list once we have the room state.
      if (isSynced) {
        this.moveOldIdentity();
        this.registerPlayer();
      }
    });

    this.observeMap(this.tokensMap, (values) => this.allTokens.set(values));
    this.observeMap(this.strokesMap, (values) =>
      this.allStrokes.set(
        values.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1)),
      ),
    );
    this.observeMap(this.fogMap, (values) =>
      this.allFog.set(sortFogMarks(values.flatMap((v) => sanitizeFogMark(v) ?? []))),
    );
    this.observeMap(this.playersMap, (values) => {
      this.players.set(values);
      // A rename or new colour on another device of the same person shows here too.
      if (this.registered) this.adopt(this.playersMap.get(this.me.id));
    });
    this.observeMap(this.scenesMap, (values) => this.storedScenes.set(values));
    const updatePictures = () => this.pictures.set([...this.picturesMap.entries()]);
    this.picturesMap.observe(updatePictures);
    updatePictures();
    const updateSettings = () =>
      this.settings.set({
        legacyGrid: this.settingsMap.get('grid'),
        activeSceneId: this.settingsMap.get('activeSceneId'),
      });
    this.settingsMap.observe(updateSettings);
    updateSettings();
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
      [
        this.tokensMap,
        this.strokesMap,
        this.settingsMap,
        this.initiativeMap,
        this.scenesMap,
        this.fogMap,
      ],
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
    // Rejoining: the room's entry wins (it may have been changed on another device).
    if (known && this.registered) this.adopt(known);
    const same =
      known &&
      known.name === this.me.name &&
      known.color === this.me.color &&
      known.personName === this.me.personName;
    if (!same) {
      // Not part of undo history: use an origin the UndoManager doesn't track.
      this.doc.transact(() => this.playersMap.set(this.me.id, this.me), SYSTEM_ORIGIN);
    }
    this.registered = true;
  }

  /**
   * Your new name and colour for this room, written to the room's entry: everyone else and your
   * other devices get it from there.
   */
  setMyIdentity(name: string, color: string): void {
    const entry: PlayerIdentity = { ...this.me, name: name.trim().slice(0, 30), color };
    this.doc.transact(() => this.playersMap.set(this.me.id, entry), SYSTEM_ORIGIN);
    // Before the first sync the observer doesn't adopt yet; without this, registering would
    // write the old name back.
    this.adopt(entry);
  }

  /** Takes name and colour from the room's entry (the person's name stays this device's). */
  private adopt(entry: PlayerIdentity | undefined): void {
    if (!entry || (entry.name === this.me.name && entry.color === this.me.color)) return;
    this.me = { ...this.me, name: entry.name, color: entry.color };
    this.provider.awareness.setLocalStateField('user', this.me);
    this.options.onIdentity?.(this.me);
  }

  /** Once per connection: hands an old device identity's tokens and drawings to the person. */
  private moveOldIdentity(): void {
    const oldId = this.options.moveFrom;
    if (!oldId) return;
    this.options = { ...this.options, moveFrom: undefined };
    const moved = moveIdentity(this.doc, oldId, this.me);
    this.options.onMoved?.(moved);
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

  private pingTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Ping a spot on the shown scene; everyone on that scene sees it with my name. Cleared after
   * it faded, so people joining later don't see old pings. Returns the ping (for showing it here).
   */
  ping(x: number, y: number): Ping {
    const ping: Ping = { id: randomId(), sceneId: this.viewSceneId(), x, y };
    const awareness = this.provider.awareness;
    awareness.setLocalStateField('ping', ping);
    clearTimeout(this.pingTimer);
    this.pingTimer = setTimeout(() => {
      if ((awareness.getLocalState() as PresenceState | null)?.ping?.id === ping.id) {
        awareness.setLocalStateField('ping', null);
      }
    }, PING_DURATION_MS);
    return ping;
  }

  /** Live pointer (Ping tool, held and moved); null when lifted. */
  setPointer(pos: { x: number; y: number } | null): void {
    this.provider.awareness.setLocalStateField(
      'pointer',
      pos ? { sceneId: this.viewSceneId(), x: pos.x, y: pos.y } : null,
    );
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

  /**
   * Creates a token on the first free square that fits it. Players under fog get the first
   * free revealed spot (centre not covered), so they can see and move their new token.
   */
  createToken(draft: Omit<Token, 'id' | 'col' | 'row'>): Token {
    const size = draft.size;
    let cell: { col: number; row: number } | undefined;
    if (!this.isGm() && this.fogEnabled()) {
      const covered = fogChecker(this.fog());
      cell = this.firstFreeCell(
        size,
        (col, row) => !covered((col + size / 2) * CELL, (row + size / 2) * CELL),
      );
    }
    const token: Token = {
      ...draft,
      id: randomId(),
      sceneId: this.viewSceneId(),
      ...(cell ?? this.firstFreeCell(size) ?? { col: 0, row: 0 }),
    };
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

  /** Remembers an uploaded token picture for reuse (D22); not undone with the token edit. */
  rememberPicture(url: string): void {
    if (this.picturesMap.has(url)) return;
    const picture: TokenPicture = { by: this.me.id, at: Date.now() };
    if (this.isGm()) picture.gm = true;
    this.doc.transact(() => this.picturesMap.set(url, picture), SYSTEM_ORIGIN);
  }

  /** A token's statuses (D21); undoable like every token edit. */
  setTokenStatuses(id: string, statuses: string[]): void {
    const clean = cleanStatuses(statuses);
    this.updateToken(id, { statuses: clean.length ? clean : undefined });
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
    return this.firstFreeCell(origin.size) ?? { col: 0, row: 0 };
  }

  /**
   * Top-left-most position where a token of this size fits without overlapping (row by row).
   * Only spots passing `allowed` count; undefined if there is none.
   */
  private firstFreeCell(
    size: number,
    allowed: (col: number, row: number) => boolean = () => true,
  ): { col: number; row: number } | undefined {
    const fits = this.fitChecker(size);
    const grid = this.grid();
    for (let row = 0; row <= grid.rows - size; row++) {
      for (let col = 0; col <= grid.cols - size; col++) {
        if (fits(col, row) && allowed(col, row)) return { col, row };
      }
    }
    return undefined;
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
      this.updateScene(this.viewSceneId(), { grid: next });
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
    const full: Stroke = {
      ...stroke,
      id: randomId(),
      sceneId: this.viewSceneId(),
      authorId: this.me.id,
      createdAt: Date.now(),
    };
    this.doc.transact(() => this.strokesMap.set(full.id, full));
  }

  /** Change a drawing, e.g. move or re-word a text (undoable). */
  updateStroke(id: string, changes: Partial<Omit<Stroke, 'id' | 'authorId' | 'createdAt'>>): void {
    const stroke = this.strokesMap.get(id);
    if (!stroke) return;
    this.doc.transact(() => this.strokesMap.set(id, { ...stroke, ...changes }));
  }

  deleteStrokes(ids: string[]): void {
    if (ids.length === 0) return;
    this.doc.transact(() => ids.forEach((id) => this.strokesMap.delete(id)));
  }

  /**
   * GM: wipe the drawings above the fog of the shown scene (undoable). Drawings under the fog are
   * map details, not table scribbles, and stay.
   */
  clearStrokes(): void {
    this.deleteStrokes(
      this.strokes()
        .filter((s) => !s.underFog)
        .map((s) => s.id),
    );
  }

  /** Drawings above the fog on the shown scene (what "Clear drawings" removes). */
  readonly clearableStrokes = computed(() => this.strokes().filter((s) => !s.underFog).length);

  /* ---------- fog of war (GM) ---------- */

  addFogMark(mark: { mode: FogMode; shape: FogShape; points: number[]; width: number }): void {
    const full: FogMark = {
      ...mark,
      id: randomId(),
      sceneId: this.viewSceneId(),
      createdAt: Date.now(),
    };
    this.doc.transact(() => this.fogMap.set(full.id, full));
  }

  /** Switch fog on (the whole map covered, apart from earlier marks) or off; undoable. */
  setFogEnabled(on: boolean): void {
    this.updateScene(this.viewSceneId(), { fog: on });
  }

  /** Cover the whole shown map again (removes its marks; undoable). */
  coverAllFog(): void {
    this.doc.transact(() => this.fog().forEach((m) => this.fogMap.delete(m.id)));
  }

  /** Reveal the whole shown map (one big mark replaces the others; undoable). */
  revealAllFog(): void {
    const { cols, rows } = this.grid();
    const margin = 10_000; // also beyond the edges, e.g. a picture larger than the map
    this.doc.transact(() => {
      this.coverAllFog();
      this.addFogMark({
        mode: 'reveal',
        shape: 'rect',
        points: [-margin, -margin, cols * CELL + margin, rows * CELL + margin],
        width: 0,
      });
    });
  }

  /* ---------- scenes ---------- */

  /**
   * Rooms from before scenes have no stored scenes: write the default scene ("Map 1", old map
   * size) the first time scenes are changed, so it doesn't disappear next to the new ones.
   * Must run inside a transaction.
   */
  private materializeScenes(): void {
    if (this.scenesMap.size === 0) {
      this.scenesMap.set(
        DEFAULT_SCENE_ID,
        defaultScene(this.settingsMap.get('grid') as Partial<GridSize> | undefined),
      );
    }
  }

  /** Merges changes into a scene (undefined values remove a field, e.g. the background). */
  updateScene(id: string, changes: Partial<Omit<Scene, 'id'>>): void {
    this.doc.transact(() => {
      this.materializeScenes();
      const current = this.scenesMap.get(id) ?? this.scenes().find((s) => s.id === id);
      if (!current) return;
      const merged: Partial<Scene> & { id: string } = { ...current, ...changes, id };
      // A map that gets its first picture starts covered, unless the GM decided about fog.
      if (changes.background && !current.background && merged.fog === undefined) merged.fog = true;
      for (const key of Object.keys(merged) as (keyof Scene)[]) {
        if (merged[key] === undefined) delete merged[key];
      }
      this.scenesMap.set(id, sanitizeScene(merged));
    });
  }

  /** GM: new scene (empty grid or with a picture – that one starts covered by fog). Returns its id. */
  createScene(init: Partial<Omit<Scene, 'id' | 'createdAt'>> = {}): string {
    const id = randomId();
    const name = init.name?.trim() || `Map ${this.scenes().length + 1}`;
    this.doc.transact(() => {
      this.materializeScenes();
      this.scenesMap.set(
        id,
        sanitizeScene({
          // A map picture stays hidden until the GM reveals it; an empty grid has nothing to hide.
          ...(init.background ? { fog: true } : {}),
          ...init,
          id,
          name,
          createdAt: Date.now(),
          grid: init.grid ?? this.grid(),
        }),
      );
    });
    return id;
  }

  /** GM: delete a scene with its tokens and drawings (undoable). The last scene stays. */
  deleteScene(id: string): void {
    const scenes = this.scenes();
    if (scenes.length <= 1) return;
    const remaining = scenes.filter((s) => s.id !== id);
    this.doc.transact(() => {
      this.materializeScenes();
      this.scenesMap.delete(id);
      for (const t of this.allTokens()) if (sceneOf(t) === id) this.tokensMap.delete(t.id);
      for (const s of this.allStrokes()) if (sceneOf(s) === id) this.strokesMap.delete(s.id);
      for (const m of this.allFog()) if (sceneOf(m) === id) this.fogMap.delete(m.id);
      if (this.activeSceneId() === id) this.settingsMap.set('activeSceneId', remaining[0]!.id);
    });
    if (this.previewSceneId() === id) this.previewSceneId.set(null);
  }

  /** GM: show a scene to everyone. */
  setActiveScene(id: string): void {
    this.doc.transact(() => {
      this.materializeScenes();
      this.settingsMap.set('activeSceneId', id);
    });
    this.previewSceneId.set(null);
  }

  /** GM: look at / prepare a scene without changing what the players see (null = back to live). */
  previewScene(id: string | null): void {
    this.previewSceneId.set(id === this.activeSceneId() ? null : id);
  }

  destroy(): void {
    this.cleanups.forEach((fn) => fn());
    clearTimeout(this.pingTimer);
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
