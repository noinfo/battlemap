import {
  afterNextRender,
  Component,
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
import type { Stroke, Token } from '@battlemap/shared';
import Konva from 'konva';
import { GRID, type RoomConnection } from '../core/room-connection';
import { CELL, createGridLayer, LABEL_MARGIN } from './grid-layer';
import { renderTokenContent, setTokenActive } from './token-render';

export type Tool = 'move' | 'draw' | 'erase';

const MIN_SCALE = 0.3;
const MAX_SCALE = 3;
const DRAG_BROADCAST_MS = 50;
const DRAW_BROADCAST_MS = 60;
/** Generous hit area so the eraser doesn't need pixel precision. */
const ERASER_HIT_WIDTH = 22;

@Component({
  selector: 'app-board',
  template: `<div
    #container
    class="board"
    [class]="'board tool-' + tool()"
    aria-label="Battle map"
  ></div>`,
  styles: `
    :host {
      display: block;
      position: relative;
      overflow: hidden;
      background: #f4f1ea;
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
  `,
})
export class Board {
  readonly connection = input.required<RoomConnection>();
  readonly tool = input<Tool>('move');
  readonly penColor = input('#222222');
  readonly penWidth = input(6);
  /** Token shown in the token panel. Tap a token to select it, tap empty space to deselect. */
  readonly selectedTokenId = model<string | undefined>(undefined);
  /** Emitted after moving a token that belongs to someone else (advisory ownership). */
  readonly movedOthersToken = output<{ ownerName: string | undefined }>();

  private readonly container = viewChild.required<ElementRef<HTMLDivElement>>('container');
  private readonly ready = signal(false);

  private stage!: Konva.Stage;
  private tokenLayer!: Konva.Layer;
  private drawLayer!: Konva.Layer;
  private liveLayer!: Konva.Layer;

  private readonly tokenNodes = new Map<string, Konva.Group>();
  private readonly strokeNodes = new Map<string, Konva.Line>();
  private readonly remoteLines = new Map<number, Konva.Line>();
  private localDragId: string | undefined;
  private remoteDragIds = new Set<string>();
  private lastDragBroadcast = 0;

  /** Pointer gesture in progress (draw or erase). */
  private gesture:
    | { kind: 'draw'; line: Konva.Line; points: number[]; lastBroadcast: number }
    | { kind: 'erase'; last: Konva.Vector2d }
    | undefined;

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
      this.liveLayer = new Konva.Layer({ listening: false });
      this.stage.add(
        createGridLayer(GRID.cols, GRID.rows),
        this.tokenLayer,
        this.drawLayer,
        this.liveLayer,
      );

      this.setupZoom();
      this.setupPinchZoom();
      this.setupPointerTools();

      this.stage.on('click tap', (e) => {
        if (this.tool() === 'move' && e.target === this.stage) this.selectedTokenId.set(undefined);
      });

      const resize = new ResizeObserver(() => {
        this.stage.size({ width: el.clientWidth, height: el.clientHeight });
      });
      resize.observe(el);
      const endGesture = () => this.endGesture();
      window.addEventListener('pointerup', endGesture);
      window.addEventListener('pointercancel', endGesture);
      destroyRef.onDestroy(() => {
        resize.disconnect();
        window.removeEventListener('pointerup', endGesture);
        window.removeEventListener('pointercancel', endGesture);
        this.stage.destroy();
      });
      this.ready.set(true);
    });

    // Tool switch: who listens to the pointer.
    effect(() => {
      const tool = this.tool();
      if (!this.ready()) return;
      this.endGesture();
      this.stage.draggable(tool === 'move');
      this.tokenLayer.listening(tool === 'move');
      this.drawLayer.listening(tool === 'erase');
      this.tokenNodes.forEach((node) => node.draggable(tool === 'move'));
      if (tool !== 'move') this.selectedTokenId.set(undefined);
    });

    // Persisted token state → Konva nodes (also re-render when the selection changes).
    effect(() => {
      const tokens = this.connection().tokens();
      const selected = this.selectedTokenId();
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
        onImageLoaded: () =>
          this.reconcileTokens(this.connection().tokens(), this.selectedTokenId()),
      });
      if (token.id !== this.localDragId && !this.remoteDragIds.has(token.id)) {
        this.settle(token.id);
      }
    }
    for (const [id, node] of this.tokenNodes) {
      if (!seen.has(id)) {
        node.destroy();
        this.tokenNodes.delete(id);
      }
    }
    if (selectedId && !seen.has(selectedId)) this.selectedTokenId.set(undefined);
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
      draggable: this.tool() === 'move',
    });
    const meId = () => this.connection().me.id;

    // Picking a token up (press or touch) shows its ownership outline until it is released.
    node.on('mousedown touchstart', () => setTokenActive(node, meId(), true));
    node.on('mouseup touchend dragend', () => setTokenActive(node, meId(), false));
    node.on('click tap', () => this.selectedTokenId.set(token.id));

    node.on('mouseenter', () => (this.stage.container().style.cursor = 'grab'));
    node.on('mouseleave', () => (this.stage.container().style.cursor = ''));

    node.on('dragstart', () => {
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
      const col = clamp(Math.round(node.x() / CELL), 0, GRID.cols - current.size);
      const row = clamp(Math.round(node.y() / CELL), 0, GRID.rows - current.size);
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

  /* ---------- strokes ---------- */

  private reconcileStrokes(strokes: Stroke[]): void {
    const seen = new Set<string>();
    for (const stroke of strokes) {
      seen.add(stroke.id);
      if (!this.strokeNodes.has(stroke.id)) {
        const line = createLine(stroke.points, stroke.color, stroke.width);
        line.setAttr('strokeId', stroke.id);
        this.strokeNodes.set(stroke.id, line);
        this.drawLayer.add(line);
      }
    }
    for (const [id, line] of this.strokeNodes) {
      if (!seen.has(id)) {
        line.destroy();
        this.strokeNodes.delete(id);
      }
    }
    // Keep stacking order = creation order.
    strokes.forEach((s, i) => this.strokeNodes.get(s.id)?.zIndex(i));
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
      if (peer.drawing && peer.drawing.points.length >= 2) {
        drawingClients.add(peer.clientId);
        let line = this.remoteLines.get(peer.clientId);
        if (!line) {
          line = createLine(peer.drawing.points, peer.drawing.color, peer.drawing.width);
          this.remoteLines.set(peer.clientId, line);
          this.liveLayer.add(line);
        } else {
          line.points(peer.drawing.points);
        }
      }
    }
    // A remote drag ended (or its player disconnected): settle on the stored position.
    for (const id of this.remoteDragIds) {
      if (!dragging.has(id) && id !== this.localDragId) this.settle(id);
    }
    this.remoteDragIds = dragging;
    for (const [clientId, line] of this.remoteLines) {
      if (!drawingClients.has(clientId)) {
        // The committed stroke arrives via the document; remove the preview a moment later.
        this.remoteLines.delete(clientId);
        setTimeout(() => line.destroy(), 150);
      }
    }
    this.liveLayer.batchDraw();
  }

  /* ---------- draw & erase ---------- */

  private setupPointerTools(): void {
    this.stage.on('pointerdown', (e) => {
      if (!e.evt.isPrimary) return;
      const tool = this.tool();
      if (tool === 'draw') {
        const pos = this.stage.getRelativePointerPosition();
        if (!pos) return;
        const points = [pos.x, pos.y, pos.x, pos.y];
        const line = createLine(points, this.penColor(), this.penWidth());
        this.liveLayer.add(line);
        this.gesture = { kind: 'draw', line, points, lastBroadcast: 0 };
      } else if (tool === 'erase') {
        const pos = this.stage.getPointerPosition();
        if (!pos) return;
        this.gesture = { kind: 'erase', last: pos };
        this.eraseAt(pos);
      }
    });

    this.stage.on('pointermove', (e) => {
      if (!e.evt.isPrimary || !this.gesture) return;
      if (this.gesture.kind === 'draw') {
        const pos = this.stage.getRelativePointerPosition();
        if (!pos) return;
        const { points, line } = this.gesture;
        const lastX = points[points.length - 2]!;
        const lastY = points[points.length - 1]!;
        // Skip tiny movements (keeps strokes small); threshold in screen pixels.
        if (Math.hypot(pos.x - lastX, pos.y - lastY) * this.stage.scaleX() < 2) return;
        if (points.length === 4 && points[0] === points[2] && points[1] === points[3]) {
          points.length = 2; // replace the initial dot
        }
        points.push(pos.x, pos.y);
        line.points(points);
        this.liveLayer.batchDraw();
        const now = performance.now();
        if (now - this.gesture.lastBroadcast >= DRAW_BROADCAST_MS) {
          this.gesture.lastBroadcast = now;
          this.connection().setDrawing({
            color: this.penColor(),
            width: this.penWidth(),
            points: [...points],
          });
        }
      } else {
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

  private eraseAt(pos: Konva.Vector2d): void {
    const shape = this.drawLayer.getIntersection(pos);
    const id = shape?.getAttr('strokeId') as string | undefined;
    if (id) {
      // Hide right away; the deletion syncs through the document.
      shape?.hide();
      this.connection().deleteStrokes([id]);
    }
  }

  private endGesture(): void {
    const gesture = this.gesture;
    this.gesture = undefined;
    if (gesture?.kind !== 'draw') return;
    this.connection().addStroke({
      points: gesture.points,
      color: this.penColor(),
      width: this.penWidth(),
    });
    this.connection().setDrawing(null);
    // The committed stroke is drawn from the document; drop the preview after it appeared.
    requestAnimationFrame(() => gesture.line.destroy());
  }

  /* ---------- zoom ---------- */

  private zoomAt(point: Konva.Vector2d, scale: number): void {
    const oldScale = this.stage.scaleX();
    const next = clamp(scale, MIN_SCALE, MAX_SCALE);
    const anchor = {
      x: (point.x - this.stage.x()) / oldScale,
      y: (point.y - this.stage.y()) / oldScale,
    };
    this.stage.scale({ x: next, y: next });
    this.stage.position({ x: point.x - anchor.x * next, y: point.y - anchor.y * next });
  }

  private setupZoom(): void {
    this.stage.on('wheel', (e) => {
      e.evt.preventDefault();
      const pointer = this.stage.getPointerPosition();
      if (!pointer) return;
      const factor = e.evt.deltaY > 0 ? 1 / 1.1 : 1.1;
      this.zoomAt(pointer, this.stage.scaleX() * factor);
    });
  }

  /** Two-finger pinch to zoom (phones/tablets), in every tool. */
  private setupPinchZoom(): void {
    let lastDistance = 0;
    this.stage.on('touchmove', (e) => {
      const touches = e.evt.touches;
      if (touches.length !== 2) return;
      e.evt.preventDefault();
      const [a, b] = [touches[0]!, touches[1]!];
      const rect = this.stage.container().getBoundingClientRect();
      const center = {
        x: (a.clientX + b.clientX) / 2 - rect.left,
        y: (a.clientY + b.clientY) / 2 - rect.top,
      };
      const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (this.stage.isDragging()) this.stage.stopDrag();
      // A second finger cancels drawing/erasing.
      if (this.gesture?.kind === 'draw') {
        this.gesture.line.destroy();
        this.connection().setDrawing(null);
      }
      this.gesture = undefined;
      if (lastDistance > 0) this.zoomAt(center, (this.stage.scaleX() * distance) / lastDistance);
      lastDistance = distance;
    });
    this.stage.on('touchend touchcancel', () => (lastDistance = 0));
  }
}

function createLine(points: number[], color: string, width: number): Konva.Line {
  return new Konva.Line({
    points,
    stroke: color,
    strokeWidth: width,
    lineCap: 'round',
    lineJoin: 'round',
    tension: 0.4,
    hitStrokeWidth: Math.max(width, ERASER_HIT_WIDTH),
  });
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
