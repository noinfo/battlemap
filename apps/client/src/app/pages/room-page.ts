import {
  Component,
  computed,
  effect,
  HostListener,
  inject,
  input,
  OnDestroy,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  isValidRoomId,
  PEN_COLORS,
  PEN_WIDTHS,
  type PlayerIdentity,
  type StrokeShape,
  type Token,
  FOG_BRUSH_SIZES,
  type FogMode,
  type FogShape,
} from '@battlemap/shared';
import { Board, type Tool } from '../board/board';
import { DEFAULT_ZOOM, formatZoom, MAX_ZOOM, MIN_ZOOM } from '../board/zoom';
import { ApiService, reloadIfAccessEnded } from '../core/api';
import { IdentityService, PLAYER_COLORS } from '../core/identity.service';
import { lockPageScroll } from '../core/page-lock';
import { type ConnectionOptions, RoomConnection } from '../core/room-connection';
import { GmDialog } from '../room/gm-dialog';
import { IdentityDialog } from '../room/identity-dialog';
import { InitiativePanel } from '../room/initiative-panel';
import { MapSetupPanel } from '../room/map-setup-panel';
import { ScenesPanel } from '../room/scenes-panel';
import { TokenPanel } from '../room/token-panel';
import { type BadgeTone, UI } from '../ui';
import { isHexColor } from '../ui/colors';
import { ThemeMenu } from '../theme/theme-menu';

const DRAW_SETTINGS_KEY = 'battlemap:draw-settings';

interface DrawSettings {
  color: string;
  width: number;
  shape: StrokeShape;
  fill: boolean;
  snap: boolean;
}

/** Drawing settings are remembered on this device (not per room). */
function loadDrawSettings(): Partial<DrawSettings> {
  try {
    return JSON.parse(localStorage.getItem(DRAW_SETTINGS_KEY) ?? '{}') as Partial<DrawSettings>;
  } catch {
    return {};
  }
}

interface Toast {
  message: string;
  action?: { label: string; run: () => void };
}

const FOG_HINTS: Record<FogShape, Record<FogMode, string>> = {
  free: {
    reveal: 'Paint over the map to reveal it to the players',
    hide: 'Paint over the map to cover it with fog again',
  },
  rect: {
    reveal: 'Drag from corner to corner to reveal a rectangle',
    hide: 'Drag from corner to corner to cover a rectangle again',
  },
  ellipse: {
    reveal: 'Drag from the centre outwards to reveal a circle',
    hide: 'Drag from the centre outwards to cover a circle again',
  },
};

const TOOL_HINTS: Record<Exclude<Tool, 'draw' | 'fog'>, string> = {
  move: 'Drag a token to move it, tap it to edit · drag empty space to pan · right-click or hold a finger still to ping',
  ping: 'Tap the map to ping a spot – everyone sees it with your name · hold and move to point along · right-click pings in every tool',
  erase: 'Swipe over a drawing to erase it · Undo brings it back',
};

const SHAPE_HINTS: Record<StrokeShape, string> = {
  free: 'Draw freely – everyone sees it right away',
  line: 'Drag to draw a straight line – its length is shown in squares',
  rect: 'Drag from one corner to the opposite corner',
  ellipse: 'Drag from the centre outwards – the radius is shown in squares',
  text: 'Tap the map to write · tap a text to change it · drag a text to move it · Enter to finish',
};

@Component({
  selector: 'app-room-page',
  imports: [
    Board,
    RouterLink,
    TokenPanel,
    GmDialog,
    IdentityDialog,
    MapSetupPanel,
    ScenesPanel,
    InitiativePanel,
    ThemeMenu,
    UI,
  ],
  templateUrl: './room-page.html',
  styleUrl: './room-page.scss',
})
export class RoomPage implements OnDestroy {
  /** Bound from the route `r/:roomId`. */
  readonly roomId = input.required<string>();

  private readonly identities = inject(IdentityService);
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  readonly colors = PLAYER_COLORS;
  readonly penColors = PEN_COLORS;
  readonly penWidths = [
    { label: 'Thin', value: PEN_WIDTHS.thin },
    { label: 'Medium', value: PEN_WIDTHS.medium },
    { label: 'Thick', value: PEN_WIDTHS.thick },
  ];
  readonly tools: { id: Tool; label: string; title: string }[] = [
    { id: 'move', label: 'Move', title: 'Move tokens and the map' },
    { id: 'draw', label: 'Draw', title: 'Draw on the map like with a marker' },
    { id: 'erase', label: 'Erase', title: 'Erase lines by swiping over them' },
    {
      id: 'ping',
      label: 'Ping',
      title:
        'Point something out: tap the map and everyone sees a ping with your name. Shortcut in every tool: right-click',
    },
  ];
  readonly shapes: { id: StrokeShape; label: string; title: string }[] = [
    { id: 'free', label: 'Freehand', title: 'Draw freely like with a marker' },
    { id: 'line', label: 'Line', title: 'Straight line, e.g. a wall' },
    { id: 'rect', label: 'Rectangle', title: 'Rectangle, e.g. a room or a table' },
    { id: 'ellipse', label: 'Circle', title: 'Circle from the centre, e.g. a spell area' },
    {
      id: 'text',
      label: 'Text',
      title: 'Write on the map – tap a text later to change or move it',
    },
  ];
  /** The Fog tool is for the GM only. */
  readonly visibleTools = computed(() =>
    this.connection()?.isGm() ? [...this.tools, this.fogTool] : this.tools,
  );
  private readonly fogTool: { id: Tool; label: string; title: string } = {
    id: 'fog',
    label: 'Fog',
    title: 'GM: fog of war – hide parts of the map from the players and reveal them bit by bit',
  };
  readonly hint = computed(() => {
    const tool = this.tool();
    if (this.board()?.gestureInProgress()) {
      return 'Lift to apply · tap “Cancel” (or press Esc) to throw it away';
    }
    if (tool === 'fog') {
      if (!this.connection()?.fogEnabled()) {
        return 'Fog hides the map from the players until you reveal parts of it';
      }
      const see = this.fogAsPlayer()
        ? 'you see the fog like the players do'
        : 'you see through the fog, players don’t';
      return `${FOG_HINTS[this.fogShape()][this.fogMode()]} · ${see} · Undo takes it back`;
    }
    if (tool !== 'draw') return TOOL_HINTS[tool];
    if (this.drawUnderFog() && this.connection()?.isGm()) {
      const shape = SHAPE_HINTS[this.drawShape()].split(' – ')[0];
      return this.connection()?.fogEnabled()
        ? `Drawing under the fog: players see it only where you reveal the map · ${shape}`
        : `Drawing under the fog – this map has no fog, so everyone sees it · ${shape}`;
    }
    return `${SHAPE_HINTS[this.drawShape()]} · Undo removes your last drawing`;
  });

  /** The map, for the zoom control in the bottom bar. */
  readonly board = viewChild(Board);
  readonly minZoom = MIN_ZOOM;
  readonly maxZoom = MAX_ZOOM;
  readonly formatZoom = formatZoom;
  isDefaultZoom(zoom: number): boolean {
    return Math.abs(zoom - DEFAULT_ZOOM) < 0.005;
  }

  readonly validRoom = computed(() => isValidRoomId(this.roomId()));
  readonly connection = signal<RoomConnection | undefined>(undefined);
  readonly name = signal(this.identities.lastName());
  readonly color = signal<string>(PLAYER_COLORS[0]);

  readonly tool = signal<Tool>('move');
  private readonly savedDraw = loadDrawSettings();
  readonly penColor = signal(
    isHexColor(this.savedDraw.color ?? '') ? this.savedDraw.color! : PEN_COLORS[0]!,
  );
  readonly penWidth = signal<number>(this.savedDraw.width ?? PEN_WIDTHS.medium);
  readonly drawShape = signal<StrokeShape>(this.savedDraw.shape ?? 'free');
  readonly drawFill = signal(this.savedDraw.fill ?? false);
  readonly snap = signal(this.savedDraw.snap ?? true);
  readonly isAreaShape = computed(
    () => this.drawShape() === 'rect' || this.drawShape() === 'ellipse',
  );
  readonly isText = computed(() => this.drawShape() === 'text');

  /* Fog tool (GM) */
  readonly fogMode = signal<FogMode>('reveal');
  readonly fogShape = signal<FogShape>('free');
  readonly fogBrush = signal<number>(FOG_BRUSH_SIZES.medium);
  /**
   * GM: new drawings go under the fog. Deliberately not remembered: after a reload the GM draws
   * above the fog again, so table scribbles are never hidden by accident.
   */
  readonly drawUnderFog = signal(false);
  /** GM looks at the map like the players (solid fog, hidden tokens). */
  readonly fogAsPlayer = signal(false);
  readonly fogModes: { id: FogMode; label: string; title: string; icon: 'eye' | 'eye-off' }[] = [
    { id: 'reveal', label: 'Reveal', title: 'Uncover parts of the map', icon: 'eye' },
    { id: 'hide', label: 'Hide', title: 'Cover parts of the map with fog again', icon: 'eye-off' },
  ];
  readonly fogShapes: {
    id: FogShape;
    label: string;
    title: string;
    icon: 'brush' | 'rect' | 'ellipse';
  }[] = [
    { id: 'free', label: 'Brush', title: 'Paint freely, e.g. along cave walls', icon: 'brush' },
    { id: 'rect', label: 'Rectangle', title: 'A rectangle, e.g. a room', icon: 'rect' },
    {
      id: 'ellipse',
      label: 'Circle',
      title: 'A circle from the centre, e.g. a light radius',
      icon: 'ellipse',
    },
  ];
  readonly fogBrushes = [
    { label: 'Small brush (half a square)', value: FOG_BRUSH_SIZES.small, dot: 8 },
    { label: 'Medium brush (one square)', value: FOG_BRUSH_SIZES.medium, dot: 13 },
    { label: 'Large brush (two squares)', value: FOG_BRUSH_SIZES.large, dot: 19 },
  ];

  /** Size of the "A" on the text size buttons. */
  textPreviewSize(width: number): number {
    return { 3: 12, 6: 16, 14: 21 }[width] ?? 16;
  }

  readonly selectedTokenId = signal<string | undefined>(undefined);
  readonly addingToken = signal(false);
  readonly selectedToken = computed(() => {
    const id = this.selectedTokenId();
    return id
      ? this.connection()
          ?.tokens()
          .find((t) => t.id === id)
      : undefined;
  });
  readonly panelOpen = computed(
    () => this.sidePanel() === null && (this.addingToken() || this.selectedToken() !== undefined),
  );

  readonly gmDialogOpen = signal(false);
  readonly identityDialogOpen = signal(false);
  /** GM side panels (right side, like the token panel – only one at a time). */
  readonly sidePanel = signal<'scenes' | 'setup' | null>(null);
  readonly initiativeOpen = signal(false);
  readonly currentTurnName = computed(() => {
    const conn = this.connection();
    const id = conn?.currentTurnId();
    return id ? conn?.initiative().find((r) => r.entry.id === id)?.name : undefined;
  });
  readonly toast = signal<Toast | undefined>(undefined);
  private toastTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * The invited person this browser belongs to (D20): undefined while asking the server, null
   * without the invite gate (or offline).
   */
  private readonly person = signal<{ id: string; name: string } | null | undefined>(undefined);
  private destroyed = false;
  /** False while finding out whether to rejoin, so the join form doesn't flash up. */
  readonly ready = signal(false);

  constructor() {
    // Suggest the invited person's name for joining, unless it was already changed (D20).
    const suggested = this.name();
    void reloadIfAccessEnded().then((me) => {
      const person = me === 'unknown' ? null : me.person;
      if (person && this.name() === suggested) this.name.set(person.name);
      this.person.set(person && { id: person.id, name: person.name });
    });

    // While the room is shown the page never scrolls – otherwise iOS Safari mixes up where
    // touches land (D19).
    effect((onCleanup) => {
      if (this.connection()) onCleanup(lockPageScroll(document));
    });

    effect(() => {
      const settings: DrawSettings = {
        color: this.penColor(),
        width: this.penWidth(),
        shape: this.drawShape(),
        fill: this.drawFill(),
        snap: this.snap(),
      };
      try {
        localStorage.setItem(DRAW_SETTINGS_KEY, JSON.stringify(settings));
      } catch {
        // not remembered – no problem
      }
    });

    // Fog is GM only: leaving the GM role leaves the Fog tool too.
    effect(() => {
      const conn = this.connection();
      if (conn && !conn.isGm()) {
        untracked(() => {
          if (this.tool() === 'fog') this.selectTool('move');
          this.drawUnderFog.set(false);
        });
      }
    });

    // Another of your devices became GM or stopped being GM while this one was open: ask the
    // server and follow (D20). Only when that changes, not on every presence update.
    effect(() => {
      const conn = this.connection();
      if (conn && this.otherDevicesGm()) untracked(() => void this.followGm(conn));
    });

    // Rejoin automatically if this browser, or this person on any device, has been here (D3, D20).
    effect(() => {
      const roomId = this.roomId();
      const person = this.person();
      if (!isValidRoomId(roomId) || person === undefined) return;
      untracked(() => void this.rejoin(roomId, person));
    });
  }

  private async rejoin(roomId: string, person: { id: string; name: string } | null): Promise<void> {
    const known = this.identities.get(roomId);
    if (!person) {
      if (known) this.connect(roomId, known, { adopt: true });
    } else {
      // A local identity of another person (the device switched people with a link) isn't ours:
      // never take it over, or that person's tokens would move to this one.
      const mine = known && (known.id === person.id || !known.personName) ? known : undefined;
      const visit = (await this.api.myRooms())?.find((r) => r.roomId === roomId);
      // Left the room (or opened another) while waiting: never connect in the background.
      if (this.destroyed || roomId !== this.roomId()) return;
      // With invite links the server knows whether this person is GM; it wins over this device.
      if (visit) this.api.rememberGm(roomId, !!visit.gm);
      if (mine || visit) {
        // Name and colour come from the room's entry once connected; these are only a start.
        const identity = this.identities.save(
          roomId,
          mine?.name ?? person.name,
          mine?.color ?? this.color(),
          person,
        );
        const moveFrom = mine && mine.id !== person.id ? mine.id : undefined;
        this.connect(roomId, identity, { adopt: true, moveFrom });
      }
    }
    this.ready.set(true);
  }

  join(): void {
    const name = this.name().trim();
    if (!name) return;
    const person = this.person() ?? undefined;
    const identity = this.identities.save(this.roomId(), name, this.color(), person);
    this.connect(this.roomId(), identity);
  }

  selectTool(tool: Tool): void {
    this.tool.set(tool);
    if (tool !== 'fog') this.fogAsPlayer.set(false);
    if (tool !== 'move') this.closePanel();
  }

  /** On phones both panels are bottom sheets, so only one is open at a time. */
  private get narrow(): boolean {
    return window.matchMedia('(max-width: 640px)').matches;
  }

  toggleInitiative(): void {
    const open = !this.initiativeOpen();
    this.initiativeOpen.set(open);
    if (open && this.narrow) this.closePanel();
  }

  onInitiativeCleared(conn: RoomConnection): void {
    this.showToast({
      message: 'Initiative list cleared.',
      action: { label: 'Undo', run: () => conn.undo() },
    });
  }

  openNewToken(): void {
    this.sidePanel.set(null);
    if (this.narrow) this.initiativeOpen.set(false);
    this.tool.set('move');
    this.selectedTokenId.set(undefined);
    this.addingToken.set(true);
  }

  onTokenSelected(id: string | undefined): void {
    if (id) this.sidePanel.set(null);
    if (id && this.narrow) this.initiativeOpen.set(false);
    this.addingToken.set(false);
    this.selectedTokenId.set(id);
  }

  closePanel(): void {
    this.addingToken.set(false);
    this.selectedTokenId.set(undefined);
  }

  onTokenDeleted(conn: RoomConnection, token: Token): void {
    this.showToast({
      message: `Token${token.name ? ' “' + token.name + '”' : ''} deleted.`,
      action: { label: 'Undo', run: () => conn.undo() },
    });
  }

  onTokenDuplicated(copy: Token): void {
    this.addingToken.set(false);
    this.selectedTokenId.set(copy.id);
    this.showToast({ message: `“${copy.name}” added next to it. Press Duplicate again for more.` });
  }

  clearDrawings(conn: RoomConnection): void {
    if (conn.clearableStrokes() === 0) return;
    const keeps = conn.strokes().some((s) => s.underFog);
    conn.clearStrokes();
    this.showToast({
      message: keeps
        ? 'Drawings cleared. Your drawings under the fog stay.'
        : 'All drawings cleared.',
      action: { label: 'Undo', run: () => conn.undo() },
    });
  }

  toggleSidePanel(panel: 'scenes' | 'setup'): void {
    const open = this.sidePanel() === panel ? null : panel;
    this.sidePanel.set(open);
    if (open) {
      this.closePanel();
      this.tool.set('move');
      if (this.narrow) this.initiativeOpen.set(false);
    }
  }

  /** Toast with Undo for GM scene/map changes. */
  revealAllFog(conn: RoomConnection): void {
    conn.revealAllFog();
    this.notifyUndoable(conn, 'The whole map is revealed.');
  }

  coverAllFog(conn: RoomConnection): void {
    conn.coverAllFog();
    this.notifyUndoable(conn, 'The whole map is covered with fog again.');
  }

  setFog(conn: RoomConnection, on: boolean): void {
    conn.setFogEnabled(on);
    if (!on) this.fogAsPlayer.set(false);
    this.notifyUndoable(
      conn,
      on ? 'Fog is on – players see nothing of this map yet.' : 'Fog is off for this map.',
    );
  }

  notifyUndoable(conn: RoomConnection, message: string): void {
    this.showToast({ message, action: { label: 'Undo', run: () => conn.undo() } });
  }

  showSceneToEveryone(conn: RoomConnection): void {
    conn.setActiveScene(conn.viewSceneId());
    this.showToast({ message: `${conn.activeScene().name} is now shown to everyone.` });
  }

  onSceneCreated(withPicture: boolean): void {
    this.sidePanel.set('setup');
    this.showToast({
      message: withPicture
        ? 'New scene opened here – line the picture up with the grid. Players still see the live scene.'
        : 'New scene opened here. Players still see the live scene.',
    });
  }

  /** GM state of this person's other open devices, e.g. "12:1,57:0"; empty without any. */
  private readonly otherDevicesGm = computed(() => {
    const conn = this.connection();
    if (!this.person() || !conn) return '';
    return conn
      .peers()
      .filter((p) => !p.isMe && p.user.id === conn.me.id)
      .map((p) => `${p.clientId}:${p.isGm ? 1 : 0}`)
      .sort()
      .join();
  });

  /** Presence can be faked, so the server decides whether this person is GM (D20). */
  private async followGm(conn: RoomConnection): Promise<void> {
    const visit = (await this.api.myRooms())?.find((r) => r.roomId === conn.roomId);
    if (!visit || this.connection() !== conn) return;
    const isGm = !!visit.gm;
    if (isGm === conn.isGm()) return;
    this.api.rememberGm(conn.roomId, isGm);
    conn.setGm(isGm);
    this.showToast({
      message: isGm
        ? 'You are the GM here too (logged in on your other device).'
        : 'You are no longer the GM (stopped on your other device).',
    });
  }

  onGmChanged(conn: RoomConnection, isGm: boolean): void {
    conn.setGm(isGm);
    this.showToast({
      message: isGm ? 'You are now the GM in this room.' : 'You are no longer the GM.',
    });
  }

  statusLabel(conn: RoomConnection): string {
    switch (conn.status()) {
      case 'connected':
        return conn.synced() ? 'Connected' : 'Loading…';
      case 'connecting':
        return 'Connecting…';
      case 'disconnected':
        return 'Reconnecting…';
    }
  }

  statusTone(conn: RoomConnection): BadgeTone {
    return conn.status() === 'connected' ? (conn.synced() ? 'success' : 'neutral') : 'highlight';
  }

  statusHint(conn: RoomConnection): string {
    return conn.status() === 'connected'
      ? 'Everything you do is shared live.'
      : 'Connection lost. Keep going – your changes are sent as soon as we are back.';
  }

  showToast(toast: Toast): void {
    this.toast.set(toast);
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toast.set(undefined), toast.action ? 6000 : 4000);
  }

  runToastAction(): void {
    this.toast()?.action?.run();
    this.toast.set(undefined);
  }

  movedOthersToken(ownerName: string | undefined): void {
    this.showToast({
      message: ownerName
        ? `You moved ${ownerName}’s token. That’s fine – just letting you know.`
        : 'You moved someone else’s token.',
    });
  }

  leave(): void {
    // Destroying the connection happens in ngOnDestroy when the route changes.
    void this.router.navigate(['/']);
  }

  /**
   * Ctrl/Cmd+Z = undo, Ctrl/Cmd+Shift+Z or Ctrl+Y = redo; + / − / 0 = zoom in / out / normal
   * size (not while typing).
   */
  @HostListener('window:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    const conn = this.connection();
    const target = event.target as HTMLElement | null;
    if (!conn || target?.closest('input, textarea, select')) return;
    if (event.key === 'Escape' && this.board()?.gestureInProgress()) {
      event.preventDefault();
      this.board()?.cancelGesture();
      return;
    }
    if (!(event.ctrlKey || event.metaKey || event.altKey)) {
      // Ctrl +/− stays the browser's own page zoom.
      const board = this.board();
      if (board && (event.key === '+' || event.key === '=')) board.zoomIn();
      else if (board && (event.key === '-' || event.key === '−')) board.zoomOut();
      else if (board && event.key === '0') board.resetZoom();
      return;
    }
    const key = event.key.toLowerCase();
    if (key === 'z' && !event.shiftKey) {
      event.preventDefault();
      conn.undo();
    } else if ((key === 'z' && event.shiftKey) || key === 'y') {
      event.preventDefault();
      conn.redo();
    }
  }

  private connect(
    roomId: string,
    identity: PlayerIdentity,
    options: Pick<ConnectionOptions, 'adopt' | 'moveFrom'> = {},
  ): void {
    this.identities.touchRoom(roomId);
    this.connection()?.destroy();
    const person = this.person() ?? undefined;
    this.connection.set(
      new RoomConnection(roomId, identity, this.api.isRememberedGm(roomId), {
        ...options,
        onIdentity: (me) => this.identities.save(roomId, me.name, me.color, person),
        onMoved: (count) => {
          if (count > 0 && person) {
            this.showToast({
              message: `Your tokens and drawings from this device now belong to ${person.name} on all devices.`,
            });
          }
        },
      }),
    );
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    clearTimeout(this.toastTimer);
    this.connection()?.destroy();
  }
}
