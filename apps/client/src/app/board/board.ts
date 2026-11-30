import {
  afterNextRender,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { columnLabel, type Token } from '@battlemap/shared';
import Konva from 'konva';
import type { RoomConnection } from '../core/room-connection';

/** Spike values; scenes get their own grid settings in T1.7. */
const CELL = 50;
const COLS = 24;
const ROWS = 16;
const LABEL_MARGIN = 28;
const MIN_SCALE = 0.3;
const MAX_SCALE = 3;
const DRAG_BROADCAST_MS = 50;

@Component({
  selector: 'app-board',
  template: `<div #container class="board" aria-label="Battle map"></div>`,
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
  `,
})
export class Board {
  readonly connection = input.required<RoomConnection>();
  /** Emitted after moving a token that belongs to someone else (advisory ownership). */
  readonly movedOthersToken = output<{ ownerName: string | undefined }>();

  private readonly container = viewChild.required<ElementRef<HTMLDivElement>>('container');
  private readonly ready = signal(false);

  private stage!: Konva.Stage;
  private tokenLayer!: Konva.Layer;
  private readonly tokenNodes = new Map<string, Konva.Group>();
  private localDragId: string | undefined;
  private remoteDragIds = new Set<string>();
  private lastDragBroadcast = 0;

  constructor() {
    const destroyRef = inject(DestroyRef);

    afterNextRender(() => {
      const el = this.container().nativeElement;
      this.stage = new Konva.Stage({
        container: el,
        width: el.clientWidth,
        height: el.clientHeight,
        draggable: true, // drag empty space to pan
        x: LABEL_MARGIN + 8,
        y: LABEL_MARGIN + 8,
      });
      this.stage.add(createGridLayer());
      this.tokenLayer = new Konva.Layer();
      this.stage.add(this.tokenLayer);
      this.setupZoom();
      // Safety net: a press released anywhere drops the "picked up" outline.
      this.stage.on('mouseup touchend', () => {
        const meId = this.connection().me.id;
        this.tokenNodes.forEach((node) => setTokenActive(node, meId, false));
      });

      const resize = new ResizeObserver(() => {
        this.stage.size({ width: el.clientWidth, height: el.clientHeight });
      });
      resize.observe(el);
      destroyRef.onDestroy(() => {
        resize.disconnect();
        this.stage.destroy();
      });
      this.ready.set(true);
    });

    // Persisted token state → Konva nodes.
    effect(() => {
      const tokens = this.connection().tokens();
      if (this.ready()) this.reconcileTokens(tokens);
    });

    // Other players' live drags (awareness) → move their token while they drag.
    effect(() => {
      const peers = this.connection().peers();
      if (!this.ready()) return;
      const dragging = new Set<string>();
      for (const peer of peers) {
        if (peer.isMe || !peer.drag) continue;
        dragging.add(peer.drag.tokenId);
        const node = this.tokenNodes.get(peer.drag.tokenId);
        if (node && peer.drag.tokenId !== this.localDragId) {
          node.position({ x: peer.drag.x, y: peer.drag.y });
          node.moveToTop();
        }
      }
      // A remote drag ended (or its player disconnected): settle on the stored position.
      for (const id of this.remoteDragIds) {
        if (!dragging.has(id) && id !== this.localDragId) this.settle(id);
      }
      this.remoteDragIds = dragging;
    });
  }

  private reconcileTokens(tokens: Token[]): void {
    const seen = new Set<string>();
    for (const token of tokens) {
      seen.add(token.id);
      let node = this.tokenNodes.get(token.id);
      if (!node) {
        node = this.createTokenNode(token);
        this.tokenNodes.set(token.id, node);
        this.tokenLayer.add(node);
      } else {
        renderTokenContent(node, token, this.connection().me.id);
      }
      node.setAttr('token', token);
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
      draggable: true,
    });
    node.setAttr('token', token);
    renderTokenContent(node, token, this.connection().me.id);

    // Picking a token up (press or touch) shows its ownership outline until it is released.
    const meId = () => this.connection().me.id;
    node.on('mousedown touchstart', () => setTokenActive(node, meId(), true));
    node.on('mouseup touchend dragend', () => setTokenActive(node, meId(), false));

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
      const current = node.getAttr('token') as Token;
      const max = { col: COLS - current.size, row: ROWS - current.size };
      const col = clamp(Math.round(node.x() / CELL), 0, max.col);
      const row = clamp(Math.round(node.y() / CELL), 0, max.row);
      node.to({ x: col * CELL, y: row * CELL, duration: 0.08 });

      const connection = this.connection();
      connection.moveToken(current.id, col, row);
      connection.setDrag(null);
      this.localDragId = undefined;
      this.stage.container().style.cursor = 'grab';

      if (current.ownerId && current.ownerId !== connection.me.id) {
        this.movedOthersToken.emit({ ownerName: connection.ownerName(current.ownerId) });
      }
    });
    return node;
  }

  private setupZoom(): void {
    this.stage.on('wheel', (e) => {
      e.evt.preventDefault();
      const oldScale = this.stage.scaleX();
      const pointer = this.stage.getPointerPosition();
      if (!pointer) return;
      const factor = e.evt.deltaY > 0 ? 1 / 1.1 : 1.1;
      const scale = clamp(oldScale * factor, MIN_SCALE, MAX_SCALE);
      const anchor = {
        x: (pointer.x - this.stage.x()) / oldScale,
        y: (pointer.y - this.stage.y()) / oldScale,
      };
      this.stage.scale({ x: scale, y: scale });
      this.stage.position({ x: pointer.x - anchor.x * scale, y: pointer.y - anchor.y * scale });
    });
  }
}

/**
 * While a token is picked up, its outline hints at ownership: green = yours,
 * red dashed = someone else's. The dash keeps it readable for red-green colour blindness.
 * At rest every token has a plain white outline.
 */
const OUTLINE = {
  rest: { stroke: '#ffffff', strokeWidth: 2, dash: [] as number[] },
  mine: { stroke: '#1f9d3a', strokeWidth: 3, dash: [] as number[] },
  others: { stroke: '#d32f2f', strokeWidth: 3, dash: [6, 4] },
};

function outlineFor(token: Token, meId: string, active: boolean) {
  if (!active || !token.ownerId) return OUTLINE.rest;
  return token.ownerId === meId ? OUTLINE.mine : OUTLINE.others;
}

/** Show or hide the ownership outline of a token node ("picked up" state). */
function setTokenActive(node: Konva.Group, meId: string, active: boolean): void {
  if (node.getAttr('active') === active) return;
  node.setAttr('active', active);
  const token = node.getAttr('token') as Token | undefined;
  const body = node.findOne<Konva.Rect>('.body');
  if (!token || !body) return;
  const outline = outlineFor(token, meId, active);
  body.setAttrs({ stroke: outline.stroke, strokeWidth: outline.strokeWidth, dash: outline.dash });
}

function renderTokenContent(node: Konva.Group, token: Token, meId: string): void {
  const outline = outlineFor(token, meId, node.getAttr('active') === true);
  node.destroyChildren();
  const size = token.size * CELL;
  const inset = 3;
  node.add(
    new Konva.Rect({
      x: inset,
      y: inset,
      width: size - inset * 2,
      height: size - inset * 2,
      name: 'body',
      fill: token.color,
      stroke: outline.stroke,
      strokeWidth: outline.strokeWidth,
      dash: outline.dash,
      cornerRadius: 6,
      shadowColor: '#000',
      shadowOpacity: 0.3,
      shadowBlur: 4,
      shadowOffsetY: 1,
    }),
    new Konva.Text({
      x: 0,
      y: 0,
      width: size,
      height: size,
      text: token.label,
      align: 'center',
      verticalAlign: 'middle',
      fontSize: Math.round(size * 0.36),
      fontStyle: 'bold',
      fill: '#ffffff',
      listening: false,
    }),
  );
  if (token.showNamePlate && token.name) {
    const plate = new Konva.Label({ x: size / 2, y: size + 2, listening: false });
    plate.add(
      new Konva.Tag({
        fill: 'rgba(20, 20, 20, 0.75)',
        cornerRadius: 4,
        pointerDirection: 'up',
        pointerWidth: 8,
        pointerHeight: 4,
      }),
      new Konva.Text({ text: token.name, fontSize: 12, padding: 3, fill: '#ffffff' }),
    );
    node.add(plate);
  }
}

function createGridLayer(): Konva.Layer {
  const layer = new Konva.Layer({ listening: false });
  const width = COLS * CELL;
  const height = ROWS * CELL;
  layer.add(new Konva.Rect({ x: 0, y: 0, width, height, fill: '#ffffff' }));
  const line = { stroke: '#c9c2b4', strokeWidth: 1 };
  for (let c = 0; c <= COLS; c++) {
    layer.add(new Konva.Line({ points: [c * CELL, 0, c * CELL, height], ...line }));
  }
  for (let r = 0; r <= ROWS; r++) {
    layer.add(new Konva.Line({ points: [0, r * CELL, width, r * CELL], ...line }));
  }
  const label = { fontSize: 13, fill: '#6b6457', align: 'center', verticalAlign: 'middle' };
  for (let c = 0; c < COLS; c++) {
    layer.add(
      new Konva.Text({
        x: c * CELL,
        y: -LABEL_MARGIN,
        width: CELL,
        height: LABEL_MARGIN,
        text: columnLabel(c),
        ...label,
      }),
    );
  }
  for (let r = 0; r < ROWS; r++) {
    layer.add(
      new Konva.Text({
        x: -LABEL_MARGIN,
        y: r * CELL,
        width: LABEL_MARGIN,
        height: CELL,
        text: String(r + 1),
        ...label,
      }),
    );
  }
  return layer;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
