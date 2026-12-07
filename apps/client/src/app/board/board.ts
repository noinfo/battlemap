import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  fogChecker,
  gridStyleOf,
  tokenRevealed,
  type FogMark,
  type FogMode,
  type FogShape,
  type GridSize,
  TEXT_MAX_LENGTH,
  TEXT_SIZES,
  type SceneBackground,
  type Stroke,
  type StrokeShape,
  type Token,
} from '@battlemap/shared';
import Konva from 'konva';
import type { RoomConnection } from '../core/room-connection';
import { PingOverlay, type PingAuthor } from './ping-render';
import { createBrushRing, createFogNode, FOG_COLOR, GM_FOG_OPACITY } from './fog-render';
import { CELL, createGrid, LABEL_MARGIN } from './grid-layer';
import { createDrawingNode, hasSize, measure, snapToGrid, type DrawingLike } from './shapes';
import { renderTokenContent, setTokenActive } from './token-render';
import {
  clampZoom,
  DEFAULT_ZOOM,
  fitZoom,
  pinchStartsZoom,
  pinchZoom,
  snapZoom,
  stepZoom,
  wheelIntent,
  wheelPinchFactor,
} from './zoom';

/** `fog` is GM only. */
export type Tool = 'move' | 'draw' | 'erase' | 'ping' | 'fog';

const DRAG_BROADCAST_MS = 50;
const POINTER_BROADCAST_MS = 50;
/** Move tool: holding still this long on the map pings that spot. */
const LONG_PRESS_MS = 550;
/** Screen pixels a press may wander and still count as "holding still". */
const HOLD_TOLERANCE = 8;
/** At most one ping per this many ms from one person (no ping storms). */
const PING_COOLDOWN_MS = 250;
const DRAW_BROADCAST_MS = 60;

// A press only becomes a drag after a few pixels, so taps (select a token, edit a text) stay taps.
Konva.dragDistance = 4;

@Component({
  selector: 'app-board',
  template: `<div
      #container
      class="board"
      [class]="
        'board tool-' + tool() + (tool() === 'draw' && drawShape() === 'text' ? ' text-mode' : '')
      "
      aria-label="Battle map"
    ></div>
    <!-- One text field, kept ready: iPads only open the keyboard if it is focused during the tap. -->
    <textarea
      #textEditor
      class="text-editor"
      rows="1"
      aria-label="Text on the map"
      [attr.maxlength]="textMaxLength"
      (keydown)="onTextKey($event)"
      (input)="autosizeEditor()"
      (blur)="commitText()"
    ></textarea>`,
  styles: `
    :host {
      display: block;
      position: relative;
      overflow: hidden;
      background: var(--app-bg);
    }
    .board {
      position: absolute;
      inset: 0;
      touch-action: none;
    }
    .tool-draw {
      cursor: crosshair;
    }
    .tool-erase {
      cursor: cell;
    }
    .tool-fog {
      cursor: crosshair;
    }
    .text-mode {
      cursor: text;
    }
    .tool-ping {
      cursor: pointer;
    }
    .board {
      /* Holding a finger down pings – no iOS callout or text selection. */
      -webkit-touch-callout: none;
      -webkit-user-select: none;
      user-select: none;
    }
    .text-editor {
      position: absolute;
      left: 0;
      top: 0;
      z-index: 3;
      margin: 0;
      padding: 0 2px;
      border: 1px dashed var(--map-editor-border);
      border-radius: 3px;
      background: var(--map-editor-bg);
      font-family: inherit;
      font-weight: 700;
      line-height: 1.15;
      resize: none;
      overflow: hidden;
      white-space: pre;
      min-width: 3ch;
      outline: none;
      /* Hidden until a text is being written. */
      opacity: 0;
      pointer-events: none;
    }
    .text-editor.active {
      opacity: 1;
      pointer-events: auto;
    }
  `,
})
export class Board {
  readonly connection = input.required<RoomConnection>();
  readonly tool = input<Tool>('move');
  readonly penColor = input('#222222');
  readonly penWidth = input(6);
  readonly drawShape = input<StrokeShape>('free');
  /** rect/ellipse: translucent fill instead of outline only. */
  readonly drawFill = input(false);
  /** Shapes snap to grid intersections (freehand never snaps). */
  readonly snap = input(true);
  /** GM map setup: the background picture can be dragged into place; tokens are locked. */
  readonly alignMode = input(false);
  /** Token shown in the token panel. Tap a token to select it, tap empty space to deselect. */
  readonly selectedTokenId = model<string | undefined>(undefined);
  /** Fog tool (GM): reveal or hide, with brush / rectangle / circle, brush diameter in board px. */
  readonly fogMode = input<FogMode>('reveal');
  readonly fogShape = input<FogShape>('free');
  readonly fogBrush = input(50);
  /** GM: new drawings go under the fog (hidden from players until revealed). */
  readonly drawUnderFog = input(false);
  /** GM: see the fog (and hidden tokens) exactly like the players do. */
  readonly fogAsPlayer = input(false);
  /** Emitted after moving a token that belongs to someone else (advisory ownership). */
  readonly movedOthersToken = output<{ ownerName: string | undefined }>();
  /** Emitted when a player tries to grab a token that is completely under the fog. */
  readonly grabbedUnderFog = output<void>();

  private readonly container = viewChild.required<ElementRef<HTMLDivElement>>('container');
  private readonly textEditor = viewChild.required<ElementRef<HTMLTextAreaElement>>('textEditor');
  readonly textMaxLength = TEXT_MAX_LENGTH;
  /** Text being written or changed (board position; id = existing text). */
  private textEdit:
    { id?: string; x: number; y: number; color: string; fontSize: number } | undefined;
  private readonly ready = signal(false);

  private stage!: Konva.Stage;
  private gridNode: Konva.Group | undefined;
  private backgroundLayer!: Konva.Layer;
  private backgroundNode: Konva.Image | undefined;
  private tokenLayer!: Konva.Layer;
  /** GM drawings under the fog (and under the tokens). */
  private underLayer!: Konva.Layer;
  private drawLayer!: Konva.Layer;
  private fogLayer!: Konva.Layer;
  /** Live previews (others' drawings, my shape in progress) on top of the drawings. */
  private readonly liveGroup = new Konva.Group({ listening: false });
  /** Fog tool: outline of the brush under the pointer. */
  private readonly brushRing = createBrushRing();

  private readonly tokenNodes = new Map<string, Konva.Group>();
  private readonly strokeNodes = new Map<string, Konva.Shape>();
  private readonly remoteLines = new Map<number, Konva.Shape>();
  private localDragId: string | undefined;
  private remoteDragIds = new Set<string>();
  private lastDragBroadcast = 0;
  /** Set while a token drag is stopped because a pinch started (the move is not saved). */
  private cancellingDrag = false;

  /** Pointer gesture in progress (draw or erase). */
  private gesture:
    | {
        kind: 'draw';
        drawing: DrawingLike;
        node: Konva.Shape;
        label: Konva.Label;
        lastBroadcast: number;
      }
    | { kind: 'erase'; last: Konva.Vector2d }
    | {
        kind: 'fog';
        mark: { mode: FogMode; shape: FogShape; points: number[]; width: number };
        node: Konva.Shape;
      }
    /** Ping tool: pinged on press; moving while held shows a live pointer to everyone. */
    | { kind: 'point'; start: Konva.Vector2d; moved: boolean; lastBroadcast: number }
    | undefined;

  /** Pings and live pointers (everyone's), above the fog. */
  private pingOverlay!: PingOverlay;
  /** Last ping id seen per client, so each ping is shown once. */
  private readonly seenPings = new Map<number, string>();
  private remotePointers: { key: string; author: PingAuthor; x: number; y: number }[] = [];
  private localPointer: Konva.Vector2d | undefined;
  private lastPing = 0;
  /** Move tool: press held still on the map → ping. */
  private longPress:
    { timer: ReturnType<typeof setTimeout>; start: Konva.Vector2d; pointerId: number } | undefined;

  /** A drawing or fog mark is in progress and can still be cancelled (see `cancelGesture`). */
  readonly gestureInProgress = signal(false);
  /** Pointer that started the current gesture. */
  private gesturePointerId: number | undefined;

  private setGesture(gesture: Board['gesture'], pointerId?: number): void {
    this.gesture = gesture;
    this.gesturePointerId = gesture ? pointerId : undefined;
    this.gestureInProgress.set(
      gesture !== undefined && gesture.kind !== 'erase' && gesture.kind !== 'point',
    );
  }

  /** Esc or the "Cancel" button: throw away the drawing or fog mark in progress. */
  cancelGesture(): void {
    const gesture = this.gesture;
    if (gesture?.kind === 'point') {
      this.setGesture(undefined);
      this.stopPointing();
      return;
    }
    if (!gesture || gesture.kind === 'erase') return;
    this.setGesture(undefined);
    gesture.node.destroy();
    if (gesture.kind === 'draw') {
      gesture.label.destroy();
      this.connection().setDrawing(null);
      this.drawLayer.batchDraw();
    } else {
      this.fogLayer.batchDraw();
    }
  }

  /**
   * Tokens players can't see: fog is on and no part of the token is revealed. Players always
   * see their own tokens; the GM sees everything unless previewing the players' view.
   */
  private readonly fogHiddenTokens = computed(() => {
    const conn = this.connection();
    if (!conn.fogEnabled() || (conn.isGm() && !this.fogAsPlayer())) return new Set<string>();
    const covered = fogChecker(conn.fog());
    const meId = conn.me.id;
    return new Set(
      conn
        .tokens()
        .filter((t) => t.ownerId !== meId && !tokenRevealed(t, covered, CELL))
        .map((t) => t.id),
    );
  });

  constructor() {
    const destroyRef = inject(DestroyRef);

    afterNextRender(() => {
      const el = this.container().nativeElement;
      this.stage = new Konva.Stage({
        container: el,
        width: el.clientWidth,
        height: el.clientHeight,
        draggable: true, // drag empty space to pan (move tool)
        x: LABEL_MARGIN + 8,
        y: LABEL_MARGIN + 8,
      });
      this.tokenLayer = new Konva.Layer();
      this.drawLayer = new Konva.Layer({ listening: false });
      this.fogLayer = new Konva.Layer({ listening: false, visible: false });
      this.backgroundLayer = new Konva.Layer({ listening: false });
      this.underLayer = new Konva.Layer({ listening: false });
      this.liveGroup.add(this.brushRing);
      this.drawLayer.add(this.liveGroup);
      // Layers bottom → top: picture + grid, GM drawings under the fog, tokens, fog, drawings.
      this.stage.add(
        this.backgroundLayer,
        this.underLayer,
        this.tokenLayer,
        this.fogLayer,
        this.drawLayer,
      );
      this.pingOverlay = new PingOverlay(this.drawLayer, this.stage);

      this.setupZoom();
      const removePinch = this.setupPinchZoom(el);
      this.setupPointerTools();
      this.setupTextTool();
      const removePing = this.setupPing();

      this.stage.on('click tap', (e) => {
        if (this.tapsSuppressed()) return;
        if (this.tool() === 'move' && e.target === this.stage) this.selectedTokenId.set(undefined);
      });

      const resize = new ResizeObserver(() => {
        this.stage.size({ width: el.clientWidth, height: el.clientHeight });
      });
      resize.observe(el);
      // Only the finger (or mouse button) that started a gesture ends it – a second finger
      // tapping "Cancel" must not apply it first.
      const endGesture = (e: PointerEvent) => {
        if (this.gesturePointerId === undefined || e.pointerId === this.gesturePointerId) {
          this.endGesture();
        }
      };
      window.addEventListener('pointerup', endGesture);
      window.addEventListener('pointercancel', endGesture);
      destroyRef.onDestroy(() => {
        resize.disconnect();
        removePinch();
        this.stopAnimation();
        removePing();
        this.cancelLongPress();
        this.pingOverlay.destroy();
        clearTimeout(this.wheelSnapTimer);
        window.removeEventListener('pointerup', endGesture);
        window.removeEventListener('pointercancel', endGesture);
        this.stage.destroy();
      });
      this.ready.set(true);
    });

    // Grid (rebuilt when map size, grid look or background presence change), above the picture.
    effect(() => {
      const scene = this.connection().scene();
      const grid = this.connection().grid();
      const style = gridStyleOf(scene);
      const overPicture = scene.background !== undefined;
      if (!this.ready()) return;
      untracked(() => {
        this.gridNode?.destroy();
        this.gridNode = createGrid(grid.cols, grid.rows, style, overPicture);
        this.backgroundLayer.add(this.gridNode); // above the map picture
        this.backgroundLayer.batchDraw();
      });
    });

    // Background picture of the shown scene.
    effect(() => {
      const background = this.connection().scene().background;
      if (this.ready()) untracked(() => this.renderBackground(background));
    });

    // Fog of war of the shown scene (GM: see-through, players: solid).
    effect(() => {
      const conn = this.connection();
      const enabled = conn.fogEnabled();
      const marks = conn.fog();
      const grid = conn.grid();
      const background = conn.scene().background;
      if (this.ready()) untracked(() => this.renderFog(enabled, marks, grid, background));
    });
    effect(() => {
      const seeThrough = this.connection().isGm() && !this.fogAsPlayer();
      if (!this.ready()) return;
      untracked(() => {
        this.fogLayer.getNativeCanvasElement().style.opacity = seeThrough
          ? String(GM_FOG_OPACITY)
          : '1';
      });
    });

    // Switching scenes: nothing selected, no half-finished gestures.
    effect(() => {
      this.connection().viewSceneId();
      untracked(() => {
        this.selectedTokenId.set(undefined);
        if (this.ready()) {
          this.endGesture();
          this.seenPings.clear();
          this.pingOverlay.clear();
        }
      });
    });

    // Map setup: the picture can be dragged; tokens and drawings stay put.
    effect(() => {
      const align = this.alignMode();
      const tool = this.tool();
      this.drawShape();
      this.connection().strokes(); // new text nodes need the right draggable state too
      const isGm = this.connection().isGm();
      if (!this.ready()) return;
      untracked(() => {
        this.backgroundLayer.listening(align);
        this.backgroundNode?.draggable(align);
        this.tokenLayer.listening(!align && tool === 'move');
        this.tokenNodes.forEach((node) => node.draggable(!align && tool === 'move'));
        // Erasing, and the text tool (tap a text to change it, drag it to move it).
        const textMode = tool === 'draw' && this.drawShape() === 'text';
        this.drawLayer.listening(!align && (tool === 'erase' || textMode));
        // Drawings under the fog are the GM's map details: only the GM erases or edits them.
        this.underLayer.listening(!align && isGm && (tool === 'erase' || textMode));
        this.underLayer.batchDraw(); // refresh its hit area, so the eraser finds the drawings
        this.strokeNodes.forEach((node) =>
          node.draggable(!align && textMode && node instanceof Konva.Text),
        );
        this.stage.draggable(align || tool === 'move');
      });
    });

    // Tool switch: finish gestures; leaving the move tool clears the selection.
    effect(() => {
      const tool = this.tool();
      if (!this.ready()) return;
      untracked(() => {
        this.endGesture();
        if (tool !== 'move') this.selectedTokenId.set(undefined);
        this.updateBrushRing();
      });
    });

    // Persisted token state → Konva nodes (also re-render when selection or turn changes).
    effect(() => {
      const tokens = this.connection().tokens();
      const selected = this.selectedTokenId();
      this.connection().currentTurnTokenId();
      this.fogHiddenTokens();
      this.compactStatus();
      if (this.ready()) untracked(() => this.reconcileTokens(tokens, selected));
    });

    // Persisted strokes → Konva lines.
    effect(() => {
      const strokes = this.connection().strokes();
      if (this.ready()) untracked(() => this.reconcileStrokes(strokes));
    });

    // Other players' live drags and in-progress drawings (awareness).
    effect(() => {
      const peers = this.connection().peers();
      if (this.ready()) untracked(() => this.applyPresence(peers));
    });
  }

  /* ---------- tokens ---------- */

  private reconcileTokens(tokens: Token[], selectedId: string | undefined): void {
    const seen = new Set<string>();
    const meId = this.connection().me.id;
    const turnTokenId = this.connection().currentTurnTokenId();
    const hidden = this.fogHiddenTokens();
    for (const token of tokens) {
      seen.add(token.id);
      let node = this.tokenNodes.get(token.id);
      if (!node) {
        node = this.createTokenNode(token);
        this.tokenNodes.set(token.id, node);
        this.tokenLayer.add(node);
      }
      node.setAttr('token', token);
      renderTokenContent(node, token, {
        meId,
        selected: token.id === selectedId,
        hasTurn: token.id === turnTokenId,
        compactStatus: this.compactStatus(),
        onImageLoaded: () =>
          this.reconcileTokens(this.connection().tokens(), this.selectedTokenId()),
      });
      if (token.id !== this.localDragId && !this.remoteDragIds.has(token.id)) {
        this.settle(token.id);
      }
      // Under the fog (players): not drawn and can't be tapped.
      node.visible(!hidden.has(token.id) || token.id === this.localDragId);
    }
    for (const [id, node] of this.tokenNodes) {
      if (!seen.has(id)) {
        node.destroy();
        this.tokenNodes.delete(id);
      }
    }
    if (selectedId && (!seen.has(selectedId) || hidden.has(selectedId))) {
      this.selectedTokenId.set(undefined);
    }
  }

  /** Animate a token node to its stored grid position. */
  private settle(tokenId: string): void {
    const node = this.tokenNodes.get(tokenId);
    const token = node?.getAttr('token') as Token | undefined;
    if (!node || !token) return;
    const target = { x: token.col * CELL, y: token.row * CELL };
    if (node.x() !== target.x || node.y() !== target.y) {
      node.to({ ...target, duration: 0.12 });
    }
  }

  private createTokenNode(token: Token): Konva.Group {
    const node = new Konva.Group({
      x: token.col * CELL,
      y: token.row * CELL,
      draggable: this.tool() === 'move' && !this.alignMode(),
    });
    const meId = () => this.connection().me.id;

    // Picking a token up (press or touch) shows its ownership outline until it is released.
    node.on('mousedown touchstart', () => setTokenActive(node, meId(), true));
    node.on('mouseup touchend dragend', () => setTokenActive(node, meId(), false));
    node.on('click tap', () => {
      if (!this.tapsSuppressed()) this.selectedTokenId.set(token.id);
    });

    node.on('mouseenter', () => (this.stage.container().style.cursor = 'grab'));
    node.on('mouseleave', () => (this.stage.container().style.cursor = ''));

    node.on('dragstart', () => {
      // Players can't grab tokens completely under the fog (not even their own).
      const conn = this.connection();
      const current = node.getAttr('token') as Token;
      if (
        !conn.isGm() &&
        conn.fogEnabled() &&
        !tokenRevealed(current, fogChecker(conn.fog()), CELL)
      ) {
        node.stopDrag();
        this.grabbedUnderFog.emit();
        return;
      }
      this.localDragId = token.id;
      node.moveToTop();
      this.stage.container().style.cursor = 'grabbing';
    });

    node.on('dragmove', () => {
      const now = performance.now();
      if (now - this.lastDragBroadcast >= DRAG_BROADCAST_MS) {
        this.lastDragBroadcast = now;
        this.connection().setDrag({ tokenId: token.id, x: node.x(), y: node.y() });
      }
    });

    node.on('dragend', () => {
      setTokenActive(node, meId(), false);
      const current = node.getAttr('token') as Token;
      if (this.localDragId !== current.id) return; // refused in dragstart (under the fog)
      if (this.cancellingDrag) {
        // A second finger turned this into a pinch: the token goes back, nothing is saved.
        this.connection().setDrag(null);
        this.localDragId = undefined;
        this.settle(current.id);
        return;
      }
      const grid = this.connection().grid();
      const col = clamp(Math.round(node.x() / CELL), 0, grid.cols - current.size);
      const row = clamp(Math.round(node.y() / CELL), 0, grid.rows - current.size);
      node.to({ x: col * CELL, y: row * CELL, duration: 0.08 });

      const connection = this.connection();
      connection.moveToken(current.id, col, row);
      connection.setDrag(null);
      this.localDragId = undefined;
      this.stage.container().style.cursor = 'grab';

      if (current.ownerId && current.ownerId !== connection.me.id) {
        this.movedOthersToken.emit({ ownerName: connection.playerName(current.ownerId) });
      }
    });
    return node;
  }

  /* ---------- background ---------- */

  private renderBackground(background: SceneBackground | undefined): void {
    if (!background) {
      this.backgroundNode?.destroy();
      this.backgroundNode = undefined;
      this.backgroundLayer.batchDraw();
      return;
    }
    let node = this.backgroundNode;
    if (!node) {
      node = new Konva.Image({ image: undefined, draggable: this.alignMode() });
      node.on('mouseenter', () => {
        if (this.alignMode()) this.stage.container().style.cursor = 'move';
      });
      node.on('mouseleave', () => (this.stage.container().style.cursor = ''));
      node.on('dragend', () => {
        const n = this.backgroundNode;
        if (!n) return;
        const conn = this.connection();
        const bg = conn.scene().background;
        if (bg) conn.updateScene(conn.viewSceneId(), { background: { ...bg, x: n.x(), y: n.y() } });
      });
      this.backgroundNode = node;
      this.backgroundLayer.add(node);
      // The grid shares this layer and must stay above the picture, whichever came first.
      node.moveToBottom();
    }
    node.position({ x: background.x, y: background.y });
    node.size({
      width: background.width * background.scale,
      height: background.height * background.scale,
    });
    const current = node.image() as HTMLImageElement | undefined;
    if (!current || current.dataset['src'] !== background.url) {
      const img = new Image();
      img.dataset['src'] = background.url;
      img.onload = () => {
        if (
          this.backgroundNode === node &&
          img.dataset['src'] === this.connection().scene().background?.url
        ) {
          node.image(img);
          this.backgroundLayer.batchDraw();
        }
      };
      img.src = background.url;
    }
    this.backgroundLayer.batchDraw();
  }

  /* ---------- strokes ---------- */

  private reconcileStrokes(strokes: Stroke[]): void {
    const seen = new Set<string>();
    for (const stroke of strokes) {
      seen.add(stroke.id);
      const existing = this.strokeNodes.get(stroke.id);
      // Drawings are replaced as a whole when changed (e.g. a text moved or re-worded).
      if (existing && existing.getAttr('stroke-data') !== stroke) {
        existing.destroy();
        this.strokeNodes.delete(stroke.id);
      }
      if (!this.strokeNodes.has(stroke.id)) {
        const node = this.createStrokeNode(stroke);
        this.strokeNodes.set(stroke.id, node);
        (stroke.underFog ? this.underLayer : this.drawLayer).add(node);
      }
    }
    this.liveGroup.moveToTop();
    this.pingOverlay.moveToTop();
    for (const [id, node] of this.strokeNodes) {
      if (!seen.has(id)) {
        node.destroy();
        this.strokeNodes.delete(id);
      }
    }
    // Keep stacking order = creation order (per layer).
    let above = 0;
    let under = 0;
    for (const s of strokes) {
      this.strokeNodes.get(s.id)?.zIndex(s.underFog ? under++ : above++);
    }
    this.underLayer.batchDraw();
  }

  private createStrokeNode(stroke: Stroke): Konva.Shape {
    const node = createDrawingNode(stroke);
    node.setAttr('strokeId', stroke.id);
    node.setAttr('stroke-data', stroke);
    if (node instanceof Konva.Text) {
      // New or re-created texts must be movable right away while the Text tool is selected.
      node.draggable(this.isTextMode());
      node.on('dragend', () =>
        this.connection().updateStroke(stroke.id, { points: [node.x(), node.y()] }),
      );
      node.on('mouseenter', () => {
        if (node.draggable()) this.stage.container().style.cursor = 'move';
      });
      node.on('mouseleave', () => (this.stage.container().style.cursor = ''));
    }
    return node;
  }

  /* ---------- text ---------- */

  private isTextMode(): boolean {
    return this.tool() === 'draw' && this.drawShape() === 'text' && !this.alignMode();
  }

  /**
   * A press on the map while a text is open only finishes that text; the tap that follows
   * must not also start a new one. Set by that press, consumed by its tap.
   */
  private swallowNextTap = false;
  private swallowUntil = 0;
  /** When the last touch "tap" was handled (its following "click" is skipped). */
  private lastTextTap = 0;

  private setupTextTool(): void {
    // Text tool: tap empty space to write, tap a text to change it (drag = move, see above).
    this.stage.on('click tap', (e) => {
      if (this.tool() !== 'draw' || this.drawShape() !== 'text' || this.alignMode()) return;
      if (this.tapsSuppressed()) return;
      // Touch: one tap arrives as "tap" and then "click" – handle the "tap", skip its "click".
      const now = performance.now();
      if (e.type === 'tap') this.lastTextTap = now;
      else if (now - this.lastTextTap < 700) return;
      if (this.textEdit) return; // the blur of the open editor finishes it first
      if (this.swallowNextTap) {
        this.swallowNextTap = false;
        if (performance.now() < this.swallowUntil) return; // this tap just closed a text
      }
      const target = e.target;
      const id = target instanceof Konva.Text ? (target.getAttr('strokeId') as string) : undefined;
      const stroke = id
        ? this.connection()
            .strokes()
            .find((s) => s.id === id)
        : undefined;
      if (stroke) {
        const [x = 0, y = 0] = stroke.points;
        target.hide();
        this.openTextEditor(
          { id, x, y, color: stroke.color, fontSize: stroke.fontSize ?? 24 },
          stroke.text ?? '',
        );
      } else {
        const pos = this.stage.getRelativePointerPosition();
        if (!pos) return;
        const fontSize = TEXT_SIZES[this.penWidth()] ?? 24;
        // The tap marks where the first line starts (middle of the letters).
        this.openTextEditor(
          { x: pos.x, y: pos.y - fontSize * 0.6, color: this.penColor(), fontSize },
          '',
        );
      }
    });
  }

  /** Must run inside the tap handler, so iPads open the keyboard. */
  private openTextEditor(edit: NonNullable<Board['textEdit']>, text: string): void {
    this.textEdit = edit;
    const el = this.textEditor().nativeElement;
    const scale = this.stage.scaleX();
    const screen = this.stage.getAbsoluteTransform().point({ x: edit.x, y: edit.y });
    el.value = text;
    el.style.left = `${screen.x}px`;
    el.style.top = `${screen.y}px`;
    el.style.fontSize = `${edit.fontSize * scale}px`;
    el.style.color = edit.color;
    el.classList.add('active');
    this.autosizeEditor();
    el.focus();
    el.setSelectionRange(text.length, text.length);
  }

  autosizeEditor(): void {
    const el = this.textEditor().nativeElement;
    el.style.width = '0';
    el.style.height = '0';
    el.style.width = `${el.scrollWidth + 8}px`;
    el.style.height = `${el.scrollHeight}px`;
  }

  onTextKey(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.textEditor().nativeElement.blur(); // → commitText
    } else if (event.key === 'Escape') {
      event.preventDefault();
      this.closeTextEditor();
    }
  }

  /** Enter, tapping elsewhere or switching tools: save the text (empty = remove it). */
  commitText(): void {
    const edit = this.textEdit;
    if (!edit) return;
    const text = this.textEditor()
      .nativeElement.value.replace(/\s+$/, '')
      .slice(0, TEXT_MAX_LENGTH);
    const conn = this.connection();
    if (edit.id) {
      if (text.trim()) conn.updateStroke(edit.id, { text });
      else conn.deleteStrokes([edit.id]);
    } else if (text.trim()) {
      conn.addStroke({
        ...this.layerChoice(),
        shape: 'text',
        points: [edit.x, edit.y],
        text,
        fontSize: edit.fontSize,
        color: edit.color,
        width: this.penWidth(),
      });
    }
    this.closeTextEditor();
  }

  private closeTextEditor(): void {
    const edit = this.textEdit;
    this.textEdit = undefined;
    const el = this.textEditor().nativeElement;
    el.classList.remove('active');
    el.value = '';
    if (document.activeElement === el) el.blur();
    if (edit?.id) this.strokeNodes.get(edit.id)?.show();
  }

  /* ---------- presence ---------- */

  private applyPresence(peers: ReturnType<RoomConnection['peers']>): void {
    const dragging = new Set<string>();
    const drawingClients = new Set<number>();
    for (const peer of peers) {
      if (peer.isMe) continue;
      if (peer.drag) {
        dragging.add(peer.drag.tokenId);
        const node = this.tokenNodes.get(peer.drag.tokenId);
        if (node && peer.drag.tokenId !== this.localDragId) {
          node.position({ x: peer.drag.x, y: peer.drag.y });
          node.moveToTop();
        }
      }
      if (peer.drawing && peer.drawing.points.length >= 4) {
        drawingClients.add(peer.clientId);
        // Shapes change form while drawn: simply recreate the preview each update.
        this.remoteLines.get(peer.clientId)?.destroy();
        const preview = createDrawingNode(peer.drawing);
        this.remoteLines.set(peer.clientId, preview);
        this.liveGroup.add(preview);
      }
    }
    // A remote drag ended (or its player disconnected): settle on the stored position.
    for (const id of this.remoteDragIds) {
      if (!dragging.has(id) && id !== this.localDragId) this.settle(id);
    }
    this.remoteDragIds = dragging;
    this.applyRemotePings(peers);
    for (const [clientId, line] of this.remoteLines) {
      if (!drawingClients.has(clientId)) {
        // The committed stroke arrives via the document; remove the preview a moment later.
        this.remoteLines.delete(clientId);
        setTimeout(() => line.destroy(), 150);
      }
    }
    this.drawLayer.batchDraw();
  }

  /* ---------- ping & pointer ---------- */

  private get me(): PingAuthor {
    const { name, color } = this.connection().me;
    return { name, color };
  }

  /** Ping a spot (board px): shown here right away, and to everyone through awareness. */
  private pingAt(pos: Konva.Vector2d): void {
    const now = performance.now();
    if (now - this.lastPing < PING_COOLDOWN_MS) return;
    this.lastPing = now;
    this.connection().ping(pos.x, pos.y);
    this.pingOverlay.add(this.me, pos.x, pos.y);
  }

  private applyRemotePings(peers: ReturnType<RoomConnection['peers']>): void {
    const sceneId = this.connection().viewSceneId();
    const pointers: typeof this.remotePointers = [];
    const present = new Set<number>();
    for (const peer of peers) {
      present.add(peer.clientId);
      if (peer.isMe) continue;
      const author = { name: peer.user.name, color: peer.user.color };
      const ping = peer.ping;
      if (ping && this.seenPings.get(peer.clientId) !== ping.id) {
        this.seenPings.set(peer.clientId, ping.id);
        if (ping.sceneId === sceneId) this.pingOverlay.add(author, ping.x, ping.y);
      }
      const pointer = peer.pointer;
      if (pointer && pointer.sceneId === sceneId) {
        pointers.push({ key: String(peer.clientId), author, x: pointer.x, y: pointer.y });
      }
    }
    for (const clientId of this.seenPings.keys()) {
      if (!present.has(clientId)) this.seenPings.delete(clientId);
    }
    this.remotePointers = pointers;
    this.refreshPointers();
  }

  private refreshPointers(): void {
    const local = this.localPointer;
    this.pingOverlay.setPointers(
      local
        ? [...this.remotePointers, { key: 'me', author: this.me, ...local }]
        : this.remotePointers,
    );
  }

  private stopPointing(): void {
    if (!this.localPointer) return;
    this.localPointer = undefined;
    this.connection().setPointer(null);
    this.refreshPointers();
  }

  private cancelLongPress(): void {
    if (this.longPress) clearTimeout(this.longPress.timer);
    this.longPress = undefined;
  }

  /**
   * Ping tool: press = ping, hold and move = live pointer. Without switching tools: right-click
   * with a mouse; holding a finger still in the Move tool on touch screens.
   */
  private setupPing(): () => void {
    this.stage.on('pointerdown', (e) => {
      if (!e.evt.isPrimary || this.alignMode() || this.textEdit || this.pinch) return;
      const screen = this.stage.getPointerPosition();
      const pos = this.stage.getRelativePointerPosition();
      if (!screen || !pos) return;
      if (isPingClick(e.evt)) {
        // Mouse: right-click pings, in every tool.
        this.pingAt(pos);
        this.suppressTapsUntil = performance.now() + 500; // no select / deselect
        return;
      }
      if (e.evt.button !== 0) return;
      if (this.tool() === 'ping') {
        this.pingAt(pos);
        this.setGesture(
          { kind: 'point', start: screen, moved: false, lastBroadcast: 0 },
          e.evt.pointerId,
        );
      } else if (this.tool() === 'move' && e.evt.pointerType !== 'mouse') {
        // Touch and pen only: holding a finger still pings. (A resting mouse never pings.)
        this.cancelLongPress();
        const timer = setTimeout(() => {
          this.longPress = undefined;
          if (this.pinch || this.localDragId || this.stage.isDragging()) return;
          this.pingAt(pos);
          // The release that follows is not a tap (no select / deselect).
          this.suppressTapsUntil = performance.now() + 800;
          navigator.vibrate?.(15);
        }, LONG_PRESS_MS);
        this.longPress = { timer, start: screen, pointerId: e.evt.pointerId };
      }
    });

    this.stage.on('pointermove', (e) => {
      if (!e.evt.isPrimary) return;
      const screen = this.stage.getPointerPosition();
      if (!screen) return;
      const press = this.longPress;
      if (
        press &&
        Math.hypot(screen.x - press.start.x, screen.y - press.start.y) > HOLD_TOLERANCE
      ) {
        this.cancelLongPress();
      }
      const gesture = this.gesture;
      if (gesture?.kind !== 'point') return;
      if (!gesture.moved) {
        const dist = Math.hypot(screen.x - gesture.start.x, screen.y - gesture.start.y);
        if (dist <= HOLD_TOLERANCE) return;
        gesture.moved = true;
      }
      const pos = this.stage.getRelativePointerPosition();
      if (!pos) return;
      this.localPointer = pos;
      this.refreshPointers();
      const now = performance.now();
      if (now - gesture.lastBroadcast >= POINTER_BROADCAST_MS) {
        gesture.lastBroadcast = now;
        this.connection().setPointer(pos);
      }
    });

    const release = (e: PointerEvent) => {
      if (this.longPress?.pointerId === e.pointerId) this.cancelLongPress();
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    this.stage.on('dragstart', () => this.cancelLongPress());
    // Right-click is the ping on the map, not the browser menu.
    const noMenu = (e: MouseEvent) => e.preventDefault();
    const el = this.stage.container();
    el.addEventListener('contextmenu', noMenu);
    return () => {
      el.removeEventListener('contextmenu', noMenu);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
    };
  }

  /* ---------- draw & erase ---------- */

  /** Board position of the pointer; shapes snap to the grid when enabled. */
  private boardPointer(shape: StrokeShape): Konva.Vector2d | undefined {
    const pos = this.stage.getRelativePointerPosition();
    if (!pos) return undefined;
    return shape !== 'free' && this.snap() ? snapToGrid(pos) : pos;
  }

  private setupPointerTools(): void {
    this.stage.on('pointerdown', (e) => {
      if (this.textEdit) {
        // First press elsewhere finishes the open text – explicitly, because iPad Safari doesn't
        // blur a text field when you tap the map. The tap that follows is ignored.
        this.swallowNextTap = true;
        this.swallowUntil = performance.now() + 1500;
        this.commitText();
        return;
      }
      if (!e.evt.isPrimary || isPingClick(e.evt)) return;
      const tool = this.tool();
      if (tool === 'draw') {
        const shape = this.drawShape();
        if (shape === 'text') return; // handled on tap
        const pos = this.boardPointer(shape);
        if (!pos) return;
        const drawing: DrawingLike = {
          shape,
          points: [pos.x, pos.y, pos.x, pos.y],
          color: this.penColor(),
          width: this.penWidth(),
          fill: (shape === 'rect' || shape === 'ellipse') && this.drawFill(),
        };
        const node = createDrawingNode(drawing);
        const label = createMeasureLabel();
        this.liveGroup.add(node, label);
        this.setGesture({ kind: 'draw', drawing, node, label, lastBroadcast: 0 }, e.evt.pointerId);
      } else if (tool === 'erase') {
        const pos = this.stage.getPointerPosition();
        if (!pos) return;
        this.setGesture({ kind: 'erase', last: pos }, e.evt.pointerId);
        this.eraseAt(pos);
      } else if (tool === 'fog') {
        this.startFog(e.evt.pointerId);
      }
    });

    this.stage.on('pointerleave', () => {
      this.brushRing.visible(false);
      this.drawLayer.batchDraw();
    });

    this.stage.on('pointermove', (e) => {
      if (!e.evt.isPrimary) return;
      this.updateBrushRing();
      if (!this.gesture) return;
      if (this.gesture.kind === 'draw') {
        this.continueDrawing(this.gesture);
      } else if (this.gesture.kind === 'fog') {
        this.continueFog(this.gesture);
      } else if (this.gesture.kind === 'erase') {
        const pos = this.stage.getPointerPosition();
        if (!pos) return;
        // Sample along the movement so fast swipes don't skip thin lines.
        const { last } = this.gesture;
        const steps = Math.max(1, Math.ceil(Math.hypot(pos.x - last.x, pos.y - last.y) / 6));
        for (let i = 1; i <= steps; i++) {
          this.eraseAt({
            x: last.x + ((pos.x - last.x) * i) / steps,
            y: last.y + ((pos.y - last.y) * i) / steps,
          });
        }
        this.gesture.last = pos;
      }
    });
  }

  private continueDrawing(gesture: Extract<NonNullable<Board['gesture']>, { kind: 'draw' }>): void {
    const { drawing } = gesture;
    const shape = drawing.shape ?? 'free';
    const pos = this.boardPointer(shape);
    if (!pos) return;
    const points = drawing.points;

    if (shape === 'free') {
      const lastX = points[points.length - 2]!;
      const lastY = points[points.length - 1]!;
      // Skip tiny movements (keeps strokes small); threshold in screen pixels.
      if (Math.hypot(pos.x - lastX, pos.y - lastY) * this.stage.scaleX() < 2) return;
      if (points.length === 4 && points[0] === points[2] && points[1] === points[3]) {
        points.length = 2; // replace the initial dot
      }
      points.push(pos.x, pos.y);
      (gesture.node as Konva.Line).points(points);
    } else {
      if (points[2] === pos.x && points[3] === pos.y) return;
      points[2] = pos.x;
      points[3] = pos.y;
      gesture.node.destroy();
      gesture.node = createDrawingNode(drawing);
      this.liveGroup.add(gesture.node);
      gesture.label.moveToTop();
      updateMeasureLabel(gesture.label, drawing, pos, this.stage.scaleX());
    }
    this.drawLayer.batchDraw();

    const now = performance.now();
    // Drawings under the fog are secret: no live preview for the others.
    if (now - gesture.lastBroadcast >= DRAW_BROADCAST_MS && !this.layerChoice().underFog) {
      gesture.lastBroadcast = now;
      this.connection().setDrawing({ ...drawing, points: [...points] });
    }
  }

  private eraseAt(pos: Konva.Vector2d): void {
    // Drawings above the fog first; the GM also erases drawings under the fog.
    const shape =
      this.drawLayer.getIntersection(pos) ??
      (this.connection().isGm() ? this.underLayer.getIntersection(pos) : null);
    const id = shape?.getAttr('strokeId') as string | undefined;
    if (id) {
      // Hide right away; the deletion syncs through the document.
      shape?.hide();
      this.connection().deleteStrokes([id]);
    }
  }

  private endGesture(): void {
    if (this.textEdit && this.tool() !== 'draw') this.commitText();
    const gesture = this.gesture;
    this.setGesture(undefined);
    if (gesture?.kind === 'point') {
      this.stopPointing();
      return;
    }
    if (gesture?.kind === 'fog') {
      this.endFog(gesture);
      return;
    }
    if (gesture?.kind !== 'draw') return;
    gesture.label.destroy();
    if (hasSize(gesture.drawing)) {
      const { shape, points, color, width, fill } = gesture.drawing;
      this.connection().addStroke({
        ...this.layerChoice(),
        shape,
        points,
        color,
        width,
        ...(fill ? { fill } : {}),
      });
    }
    this.connection().setDrawing(null);
    // The committed drawing comes from the document; drop the preview after it appeared.
    requestAnimationFrame(() => gesture.node.destroy());
  }

  /** Where a new drawing goes: under the fog only for the GM who chose so. */
  private layerChoice(): { underFog?: true } {
    return this.drawUnderFog() && this.connection().isGm() ? { underFog: true } : {};
  }

  /* ---------- fog of war ---------- */

  /** Fog over the map (and over a picture reaching beyond it), with all reveal/hide marks. */
  private renderFog(
    enabled: boolean,
    marks: FogMark[],
    grid: GridSize,
    background: SceneBackground | undefined,
  ): void {
    // Keep a mark that is being drawn right now.
    const live = this.gesture?.kind === 'fog' ? this.gesture.node : undefined;
    live?.remove();
    this.fogLayer.destroyChildren();
    this.fogLayer.visible(enabled);
    if (enabled) {
      let [x1, y1, x2, y2] = [0, 0, grid.cols * CELL, grid.rows * CELL];
      if (background) {
        x1 = Math.min(x1, background.x);
        y1 = Math.min(y1, background.y);
        x2 = Math.max(x2, background.x + background.width * background.scale);
        y2 = Math.max(y2, background.y + background.height * background.scale);
      }
      this.fogLayer.add(
        new Konva.Rect({
          x: x1,
          y: y1,
          width: x2 - x1,
          height: y2 - y1,
          fill: FOG_COLOR,
          listening: false,
        }),
      );
      for (const mark of marks) this.fogLayer.add(createFogNode(mark));
      if (live) this.fogLayer.add(live);
    }
    this.fogLayer.batchDraw();
  }

  private fogPointer(shape: FogShape): Konva.Vector2d | undefined {
    const pos = this.stage.getRelativePointerPosition();
    if (!pos) return undefined;
    return shape !== 'free' && this.snap() ? snapToGrid(pos) : pos;
  }

  private startFog(pointerId: number): void {
    const conn = this.connection();
    if (!conn.isGm() || !conn.fogEnabled() || this.alignMode()) return;
    const shape = this.fogShape();
    const pos = this.fogPointer(shape);
    if (!pos) return;
    const mark = {
      mode: this.fogMode(),
      shape,
      points: shape === 'free' ? [pos.x, pos.y] : [pos.x, pos.y, pos.x, pos.y],
      width: this.fogBrush(),
    };
    const node = createFogNode(mark);
    this.fogLayer.add(node);
    this.fogLayer.batchDraw();
    this.setGesture({ kind: 'fog', mark, node }, pointerId);
  }

  private continueFog(gesture: Extract<NonNullable<Board['gesture']>, { kind: 'fog' }>): void {
    const { mark } = gesture;
    const pos = this.fogPointer(mark.shape);
    if (!pos) return;
    const points = mark.points;
    if (mark.shape === 'free') {
      const lastX = points[points.length - 2]!;
      const lastY = points[points.length - 1]!;
      // Skip tiny movements (keeps marks small); threshold in screen pixels.
      if (Math.hypot(pos.x - lastX, pos.y - lastY) * this.stage.scaleX() < 3) return;
      points.push(pos.x, pos.y);
      (gesture.node as Konva.Line).points(points.length >= 4 ? points : [...points, ...points]);
    } else {
      if (points[2] === pos.x && points[3] === pos.y) return;
      points[2] = pos.x;
      points[3] = pos.y;
      gesture.node.destroy();
      gesture.node = createFogNode(mark);
      this.fogLayer.add(gesture.node);
    }
    this.fogLayer.batchDraw();
  }

  private endFog(gesture: Extract<NonNullable<Board['gesture']>, { kind: 'fog' }>): void {
    const [x1 = 0, y1 = 0, x2 = x1, y2 = y1] = gesture.mark.points;
    const hasSize = gesture.mark.shape === 'free' || Math.hypot(x2 - x1, y2 - y1) >= 5;
    if (hasSize) {
      // The preview stays until the stored mark is drawn in its place.
      this.connection().addFogMark(gesture.mark);
    } else {
      gesture.node.destroy();
      this.fogLayer.batchDraw();
    }
  }

  /** Fog brush: dashed circle the size of the brush under the pointer. */
  private updateBrushRing(): void {
    const show =
      this.tool() === 'fog' &&
      this.fogShape() === 'free' &&
      this.connection().fogEnabled() &&
      !this.pinch;
    const pos = show ? this.stage.getRelativePointerPosition() : null;
    if (!pos && !this.brushRing.visible()) return;
    if (pos) this.brushRing.setAttrs({ x: pos.x, y: pos.y, radius: this.fogBrush() / 2 });
    this.brushRing.visible(!!pos);
    this.drawLayer.batchDraw();
  }

  /* ---------- zoom ---------- */

  /** Current zoom (1 = normal size), shown in the zoom control. */
  readonly zoom = signal(DEFAULT_ZOOM);
  /** Below this zoom, token statuses shrink to a dot (re-renders tokens only when crossing it). */
  private readonly compactStatus = computed(() => this.zoom() < 0.6);
  /** Running zoom animation (buttons, wheel steps, settling after a pinch). */
  private animation: { frame: number; zoom: number } | undefined;
  /** Two-finger gesture in progress: pans with the fingers, zooms once they spread or close. */
  private pinch:
    | {
        startDistance: number;
        startZoom: number;
        zooming: boolean;
        anchor: Konva.Vector2d;
        center: Konva.Vector2d;
      }
    | undefined;
  /** After a pinch, the finger still on the glass does nothing until all fingers are lifted. */
  private touchLocked = false;
  private touchCount = 0;
  /** Taps right after a pinch are leftovers of it, not real taps. */
  private suppressTapsUntil = 0;
  /** Trackpad pinch in Safari (gesture events) – ignore the matching wheel events meanwhile. */
  private safariGesture: { zoom: number; point: Konva.Vector2d } | undefined;
  private lastWheelStep = 0;
  private wheelSnapTimer: ReturnType<typeof setTimeout> | undefined;

  /** Zoom in one step (around the middle of the view). */
  zoomIn(): void {
    this.zoomTo(stepZoom(this.targetZoom(), 1));
  }

  /** Zoom out one step (around the middle of the view). */
  zoomOut(): void {
    this.zoomTo(stepZoom(this.targetZoom(), -1));
  }

  /** Back to normal size (one square = 50 pixels), keeping the middle of the view in place. */
  resetZoom(): void {
    this.zoomTo(DEFAULT_ZOOM);
  }

  /** Zoom and move so the whole map (with its row/column labels) fits into the view. */
  showWholeMap(): void {
    const grid = this.connection().grid();
    const content = {
      width: grid.cols * CELL + LABEL_MARGIN,
      height: grid.rows * CELL + LABEL_MARGIN,
    };
    const view = { width: this.stage.width(), height: this.stage.height() };
    const zoom = fitZoom(content, view);
    // The labels sit left of / above the map at negative coordinates.
    this.animateView(zoom, {
      x: view.width / 2 - (content.width / 2 - LABEL_MARGIN) * zoom,
      y: view.height / 2 - (content.height / 2 - LABEL_MARGIN) * zoom,
    });
  }

  private tapsSuppressed(): boolean {
    return performance.now() < this.suppressTapsUntil;
  }

  /** Where a running animation is heading, otherwise the current zoom. */
  private targetZoom(): number {
    return this.animation?.zoom ?? this.stage.scaleX();
  }

  private viewCenter(): Konva.Vector2d {
    return { x: this.stage.width() / 2, y: this.stage.height() / 2 };
  }

  /** Board position under a point of the view. */
  private boardPointAt(point: Konva.Vector2d): Konva.Vector2d {
    const zoom = this.stage.scaleX();
    return { x: (point.x - this.stage.x()) / zoom, y: (point.y - this.stage.y()) / zoom };
  }

  private setView(zoom: number, position: Konva.Vector2d): void {
    // An open text field would no longer sit on its spot – finish it first.
    if (this.textEdit && zoom !== this.stage.scaleX()) this.commitText();
    this.stage.scale({ x: zoom, y: zoom });
    this.stage.position(position);
    this.zoom.set(zoom);
  }

  /** Zoom immediately, keeping the board point under `point` where it is. */
  private zoomAt(point: Konva.Vector2d, zoom: number): void {
    const next = clampZoom(zoom);
    const anchor = this.boardPointAt(point);
    this.setView(next, { x: point.x - anchor.x * next, y: point.y - anchor.y * next });
  }

  /** Zoom smoothly, keeping the board point under `point` (default: middle of the view). */
  private zoomTo(zoom: number, point = this.viewCenter()): void {
    const next = clampZoom(zoom);
    // Aim from where a running animation is heading, so quick repeated clicks add up.
    const anim = this.animation;
    if (anim) {
      cancelAnimationFrame(anim.frame);
      this.animation = undefined;
    }
    const anchor = this.boardPointAt(point);
    this.animateView(next, { x: point.x - anchor.x * next, y: point.y - anchor.y * next });
  }

  private stopAnimation(): void {
    if (this.animation) cancelAnimationFrame(this.animation.frame);
    this.animation = undefined;
  }

  private animateView(zoom: number, position: Konva.Vector2d, duration = 180): void {
    this.stopAnimation();
    const from = { zoom: this.stage.scaleX(), x: this.stage.x(), y: this.stage.y() };
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const k = 1 - Math.pow(1 - t, 3); // ease out
      this.setView(from.zoom + (zoom - from.zoom) * k, {
        x: from.x + (position.x - from.x) * k,
        y: from.y + (position.y - from.y) * k,
      });
      if (t < 1) this.animation = { frame: requestAnimationFrame(step), zoom };
      else this.animation = undefined;
    };
    this.animation = { frame: requestAnimationFrame(step), zoom };
  }

  /** Mouse wheel: one notch = one zoom step. Trackpad: pinch zooms smoothly, scrolling pans. */
  private setupZoom(): void {
    this.stage.on('wheel', (e) => {
      e.evt.preventDefault();
      const pointer = this.stage.getPointerPosition();
      if (!pointer) return;
      const intent = wheelIntent(e.evt);
      if (intent === 'pan') {
        this.stopAnimation();
        this.stage.position({ x: this.stage.x() - e.evt.deltaX, y: this.stage.y() - e.evt.deltaY });
      } else if (intent === 'pinch') {
        if (this.safariGesture) return;
        this.stopAnimation();
        this.zoomAt(pointer, this.stage.scaleX() * wheelPinchFactor(e.evt.deltaY));
        // Settle on a nearby preset once the pinch is over.
        clearTimeout(this.wheelSnapTimer);
        this.wheelSnapTimer = setTimeout(() => this.settleZoom(pointer), 200);
      } else {
        // Fast wheels send several events per notch.
        const now = performance.now();
        if (now - this.lastWheelStep < 90) return;
        this.lastWheelStep = now;
        this.zoomTo(stepZoom(this.targetZoom(), e.evt.deltaY > 0 ? -1 : 1), pointer);
      }
    });
  }

  /** After a pinch: land exactly on a preset if the zoom is close to one. */
  private settleZoom(point: Konva.Vector2d): void {
    const zoom = this.stage.scaleX();
    const snapped = snapZoom(zoom);
    if (snapped !== zoom) this.zoomTo(snapped, point);
  }

  /**
   * Two-finger pinch (phones/tablets), in every tool. Handled on the raw touch events before
   * Konva sees them: while two fingers are down, Konva gets no movement, so nothing is dragged,
   * drawn or tapped by accident.
   */
  private setupPinchZoom(el: HTMLElement): () => void {
    const touchCenter = (touches: TouchList): Konva.Vector2d => {
      const rect = el.getBoundingClientRect();
      const [a, b] = [touches[0]!, touches[1]!];
      return {
        x: (a.clientX + b.clientX) / 2 - rect.left,
        y: (a.clientY + b.clientY) / 2 - rect.top,
      };
    };
    const touchDistance = (touches: TouchList): number => {
      const [a, b] = [touches[0]!, touches[1]!];
      return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    };

    const onStart = (e: TouchEvent) => {
      this.touchCount = e.touches.length;
      if (e.touches.length < 2 || this.pinch) return;
      this.cancelForPinch();
      const center = touchCenter(e.touches);
      this.pinch = {
        startDistance: touchDistance(e.touches),
        startZoom: this.stage.scaleX(),
        zooming: false,
        anchor: this.boardPointAt(center),
        center,
      };
    };

    const onMove = (e: TouchEvent) => {
      if (!this.pinch && !this.touchLocked) return;
      e.preventDefault();
      e.stopPropagation(); // Konva must not drag or draw with these fingers
      const pinch = this.pinch;
      if (!pinch || e.touches.length < 2) return;
      const center = touchCenter(e.touches);
      const distance = touchDistance(e.touches);
      if (!pinch.zooming && pinchStartsZoom(pinch.startDistance, distance)) {
        // Start zooming from here, so there's no jump.
        pinch.zooming = true;
        pinch.startDistance = distance;
        pinch.startZoom = this.stage.scaleX();
      }
      const zoom = pinch.zooming
        ? pinchZoom(pinch.startZoom, pinch.startDistance, distance)
        : pinch.startZoom;
      // The spot between the fingers stays between the fingers (so two fingers also pan).
      pinch.center = center;
      this.setView(zoom, {
        x: center.x - pinch.anchor.x * zoom,
        y: center.y - pinch.anchor.y * zoom,
      });
    };

    const onEnd = (e: TouchEvent) => {
      this.touchCount = e.touches.length;
      const pinch = this.pinch;
      if (pinch && e.touches.length < 2) {
        this.pinch = undefined;
        this.touchLocked = e.touches.length > 0;
        if (pinch.zooming) this.settleZoom(pinch.center);
      } else if (this.touchLocked && e.touches.length === 0) {
        this.touchLocked = false;
      }
      if (pinch || this.touchLocked) this.suppressTapsUntil = performance.now() + 500;
      else if (e.touches.length === 0 && this.tapsSuppressed()) {
        this.suppressTapsUntil = performance.now() + 400; // the "click" that follows the touch
      }
    };

    // Konva also listens to pointer events; keep the pinch fingers away from it as well.
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch' && (this.pinch || this.touchLocked)) e.stopPropagation();
    };

    // Safari: stop the page itself from zooming; a trackpad pinch (no fingers on the glass)
    // arrives only as these gesture events and zooms the map.
    const onGesture = (e: Event) => {
      e.preventDefault();
      const g = e as Event & { scale: number; clientX: number; clientY: number };
      if (e.type === 'gesturestart') {
        if (this.touchCount > 0) return;
        const rect = el.getBoundingClientRect();
        this.stopAnimation();
        this.safariGesture = {
          zoom: this.stage.scaleX(),
          point: { x: g.clientX - rect.left, y: g.clientY - rect.top },
        };
      } else if (e.type === 'gesturechange' && this.safariGesture) {
        const { zoom, point } = this.safariGesture;
        this.zoomAt(point, pinchZoom(zoom, 1, g.scale));
      } else if (e.type === 'gestureend' && this.safariGesture) {
        const { point } = this.safariGesture;
        this.safariGesture = undefined;
        this.settleZoom(point);
      }
    };

    const active = { capture: true, passive: false } as const;
    el.addEventListener('touchstart', onStart, active);
    el.addEventListener('touchmove', onMove, active);
    el.addEventListener('touchend', onEnd, active);
    el.addEventListener('touchcancel', onEnd, active);
    el.addEventListener('pointermove', onPointerMove, true);
    const gestures = ['gesturestart', 'gesturechange', 'gestureend'];
    gestures.forEach((type) => el.addEventListener(type, onGesture, active));
    return () => {
      el.removeEventListener('touchstart', onStart, active);
      el.removeEventListener('touchmove', onMove, active);
      el.removeEventListener('touchend', onEnd, active);
      el.removeEventListener('touchcancel', onEnd, active);
      el.removeEventListener('pointermove', onPointerMove, true);
      gestures.forEach((type) => el.removeEventListener(type, onGesture, active));
    };
  }

  /** A second finger arrived: whatever the first finger started is cancelled, not committed. */
  private cancelForPinch(): void {
    this.stopAnimation();
    this.cancelLongPress();
    this.suppressTapsUntil = performance.now() + 500;
    this.cancelGesture();
    this.brushRing.visible(false);
    this.setGesture(undefined);
    if (this.stage.isDragging()) this.stage.stopDrag();
    this.cancellingDrag = true;
    try {
      this.tokenNodes.forEach((node) => node.isDragging() && node.stopDrag());
    } finally {
      this.cancellingDrag = false;
    }
    if (this.backgroundNode?.isDragging()) this.backgroundNode.stopDrag();
    this.strokeNodes.forEach((node) => node.isDragging() && node.stopDrag());
  }
}

/** Small label next to the pointer showing the size of the shape being drawn. */
function createMeasureLabel(): Konva.Label {
  const label = new Konva.Label({ visible: false, listening: false });
  label.add(
    new Konva.Tag({ fill: 'rgba(20, 20, 20, 0.8)', cornerRadius: 4 }),
    new Konva.Text({ fontSize: 13, padding: 4, fill: '#ffffff' }),
  );
  return label;
}

function updateMeasureLabel(
  label: Konva.Label,
  drawing: DrawingLike,
  pos: Konva.Vector2d,
  scale: number,
): void {
  const text = measure(drawing);
  label.visible(text !== undefined);
  if (!text) return;
  label.getText().text(text);
  // Keep the label the same size on screen regardless of zoom.
  label.scale({ x: 1 / scale, y: 1 / scale });
  label.position({ x: pos.x + 14 / scale, y: pos.y + 14 / scale });
}

/**
 * Mouse right-click. On a Mac, Ctrl + click is the system's right-click, so it counts too
 * (browsers report it as a left click with Ctrl held).
 */
function isPingClick(e: PointerEvent): boolean {
  if (e.pointerType !== 'mouse') return false;
  const macCtrlClick = e.button === 0 && e.ctrlKey && /Mac/.test(navigator.platform);
  return e.button === 2 || macCtrlClick;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
