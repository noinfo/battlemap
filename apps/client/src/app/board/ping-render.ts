import { PING_DURATION_MS } from '@battlemap/shared';
import Konva from 'konva';
import { textColorOn } from '../ui/colors';

/** Who pinged or points: shown on every ping so everyone knows who it was. */
export interface PingAuthor {
  name: string;
  color: string;
}

/** One ring pulse (ms); three pulses in a row, then the name fades out. */
const PULSE_MS = 900;
const PULSES = 3;
const FADE_MS = 700;
/** Ring radius on screen (px), independent of zoom. */
const RING_FROM = 8;
const RING_TO = 60;
/** Keep the off-screen markers this far inside the edge of the view (screen px). */
const EDGE_INSET = 34;

interface ActivePing {
  author: PingAuthor;
  x: number;
  y: number;
  start: number;
  node: Konva.Group;
  rings: Konva.Circle[];
  edge: Konva.Group;
}

interface ActivePointer {
  node: Konva.Group;
  edge: Konva.Group;
  x: number;
  y: number;
  /** Fading trail of recent positions (board px, time). */
  trail: { x: number; y: number; t: number }[];
  trailNode: Konva.Line;
}

/**
 * Pings and live pointers, drawn above the fog on the drawing layer. Everything is sized in
 * screen pixels (so it stays visible when zoomed out) and carries the author's name in their
 * colour. A ping outside the visible part of the map gets a marker at the edge of the view,
 * pointing towards it – important for the GM's screen share, where the view is fixed.
 */
export class PingOverlay {
  private readonly group = new Konva.Group({ listening: false });
  private readonly pings: ActivePing[] = [];
  private readonly pointers = new Map<string, ActivePointer>();
  private readonly animation: Konva.Animation;

  constructor(
    private readonly layer: Konva.Layer,
    private readonly stage: Konva.Stage,
  ) {
    layer.add(this.group);
    this.animation = new Konva.Animation(() => this.tick(), layer);
  }

  /** Keep the pings above all drawings. */
  moveToTop(): void {
    this.group.moveToTop();
  }

  add(author: PingAuthor, x: number, y: number): void {
    const rings = Array.from({ length: PULSES }, () => {
      const halo = new Konva.Circle({ radius: RING_FROM, stroke: '#ffffff', strokeWidth: 9 });
      const ring = new Konva.Circle({ radius: RING_FROM, stroke: author.color, strokeWidth: 5 });
      return [halo, ring];
    }).flat();
    const dot = new Konva.Circle({
      radius: 7,
      fill: author.color,
      stroke: '#ffffff',
      strokeWidth: 2.5,
      shadowColor: '#000000',
      shadowBlur: 4,
      shadowOpacity: 0.35,
    });
    const node = new Konva.Group({ x, y, listening: false });
    node.add(...rings, dot, createNameLabel(author, -14));
    const edge = createEdgeMarker(author);
    this.group.add(node, edge);
    this.pings.push({ author, x, y, start: performance.now(), node, rings, edge });
    this.ensureRunning();
  }

  /** Live pointers of everyone currently pointing (key = whatever identifies the client). */
  setPointers(list: { key: string; author: PingAuthor; x: number; y: number }[]): void {
    const now = performance.now();
    const keep = new Set<string>();
    for (const { key, author, x, y } of list) {
      keep.add(key);
      let pointer = this.pointers.get(key);
      if (!pointer) {
        const node = new Konva.Group({ listening: false });
        node.add(
          new Konva.Circle({ radius: 14, fill: author.color, opacity: 0.25 }),
          new Konva.Circle({
            radius: 6,
            fill: author.color,
            stroke: '#ffffff',
            strokeWidth: 2.5,
          }),
          createNameLabel(author, -16),
        );
        const trailNode = new Konva.Line({
          stroke: author.color,
          lineCap: 'round',
          lineJoin: 'round',
          opacity: 0.55,
          listening: false,
        });
        const edge = createEdgeMarker(author);
        pointer = { node, edge, x, y, trail: [], trailNode };
        this.group.add(trailNode, node, edge);
        this.pointers.set(key, pointer);
      }
      pointer.x = x;
      pointer.y = y;
      pointer.trail.push({ x, y, t: now });
    }
    for (const [key, pointer] of this.pointers) {
      if (!keep.has(key)) {
        pointer.node.destroy();
        pointer.edge.destroy();
        pointer.trailNode.destroy();
        this.pointers.delete(key);
      }
    }
    this.ensureRunning();
  }

  /** Switching scenes: pings and pointers of the old scene disappear. */
  clear(): void {
    this.pings.splice(0).forEach((p) => (p.node.destroy(), p.edge.destroy()));
    this.setPointers([]);
    this.layer.batchDraw();
  }

  destroy(): void {
    this.animation.stop();
    this.group.destroy();
  }

  private ensureRunning(): void {
    if (!this.animation.isRunning()) this.animation.start();
  }

  private tick(): void {
    const now = performance.now();
    const scale = 1 / this.stage.scaleX();
    const total = Math.max(PING_DURATION_MS, PULSES * PULSE_MS);

    for (let i = this.pings.length - 1; i >= 0; i--) {
      const ping = this.pings[i]!;
      const age = now - ping.start;
      if (age >= total) {
        ping.node.destroy();
        ping.edge.destroy();
        this.pings.splice(i, 1);
        continue;
      }
      ping.node.scale({ x: scale, y: scale });
      // Pulses one after another; each ring grows and fades.
      for (let p = 0; p < PULSES; p++) {
        const t = (age - p * PULSE_MS * 0.55) / PULSE_MS;
        const visible = t >= 0 && t <= 1;
        const k = 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 2);
        const radius = RING_FROM + (RING_TO - RING_FROM) * k;
        for (const ring of [ping.rings[p * 2]!, ping.rings[p * 2 + 1]!]) {
          ring.visible(visible);
          ring.radius(radius);
          ring.opacity(visible ? 1 - k : 0);
        }
      }
      const fade = Math.min(1, (total - age) / FADE_MS);
      const pop = Math.min(1, age / 160);
      ping.node.opacity(fade);
      // The name label pops in.
      const label = ping.node.findOne<Konva.Label>('Label');
      label?.scale({ x: 0.7 + 0.3 * pop, y: 0.7 + 0.3 * pop });
      this.placeEdge(ping.edge, ping.x, ping.y, scale, fade);
    }

    for (const pointer of this.pointers.values()) {
      pointer.node.position({ x: pointer.x, y: pointer.y });
      pointer.node.scale({ x: scale, y: scale });
      // Trail of the last moment, so a quick circle around something stays visible briefly.
      pointer.trail = pointer.trail.filter((p) => now - p.t < 600);
      const pts = pointer.trail.flatMap((p) => [p.x, p.y]);
      pointer.trailNode.points(pts.length >= 4 ? pts : []);
      pointer.trailNode.strokeWidth(5 * scale);
      this.placeEdge(pointer.edge, pointer.x, pointer.y, scale, 1);
    }

    if (this.pings.length === 0 && this.pointers.size === 0) {
      this.animation.stop();
    }
  }

  /** Show the edge marker when the spot is outside the view, pointing towards it. */
  private placeEdge(edge: Konva.Group, x: number, y: number, scale: number, opacity: number): void {
    const transform = this.stage.getAbsoluteTransform();
    const screen = transform.point({ x, y });
    const view = { width: this.stage.width(), height: this.stage.height() };
    const marker = edgeMarkerPosition(screen, view, EDGE_INSET);
    edge.visible(marker !== undefined);
    if (!marker) return;
    const board = transform.copy().invert().point(marker.position);
    edge.position(board);
    // A gentle pulse, so the marker at the edge catches the eye.
    const pulse = 1 + 0.08 * Math.sin(performance.now() / 140);
    edge.scale({ x: scale * pulse, y: scale * pulse });
    edge.opacity(opacity);
    const arrow = edge.findOne('.arrow');
    if (arrow) {
      // Just outside the name pill, in the direction of the spot.
      const half = edge.getAttr('labelSize') as { w: number; h: number };
      const cos = Math.cos(marker.angle);
      const sin = Math.sin(marker.angle);
      const reach = Math.min(
        half.w / Math.max(Math.abs(cos), 1e-3),
        half.h / Math.max(Math.abs(sin), 1e-3),
      );
      arrow.position({ x: cos * (reach + 3), y: sin * (reach + 3) });
      arrow.rotation((marker.angle * 180) / Math.PI);
    }
  }
}

/** Name in a pill of the author's colour, with a little pointer down to the spot. */
function createNameLabel(author: PingAuthor, offsetY: number): Konva.Label {
  const label = new Konva.Label({ y: offsetY, listening: false });
  label.add(
    new Konva.Tag({
      fill: author.color,
      stroke: '#ffffff',
      strokeWidth: 1.5,
      pointerDirection: 'down',
      pointerWidth: 10,
      pointerHeight: 6,
      cornerRadius: 6,
      shadowColor: '#000000',
      shadowBlur: 6,
      shadowOpacity: 0.3,
    }),
    new Konva.Text({
      text: author.name,
      fontSize: 14,
      fontStyle: 'bold',
      fontFamily: 'system-ui, sans-serif',
      padding: 5,
      fill: textColorOn(author.color),
    }),
  );
  return label;
}

/** Round marker with the author's name and an arrow towards a spot outside the view. */
function createEdgeMarker(author: PingAuthor): Konva.Group {
  const group = new Konva.Group({ visible: false, listening: false });
  const arrow = new Konva.Group({ name: 'arrow' });
  arrow.add(
    new Konva.Line({
      points: [0, -9, 13, 0, 0, 9],
      closed: true,
      fill: author.color,
      stroke: '#ffffff',
      strokeWidth: 2,
    }),
  );
  const label = new Konva.Label({ listening: false });
  label.add(
    new Konva.Tag({
      fill: author.color,
      stroke: '#ffffff',
      strokeWidth: 2,
      cornerRadius: 12,
      shadowColor: '#000000',
      shadowBlur: 6,
      shadowOpacity: 0.35,
    }),
    new Konva.Text({
      text: author.name,
      fontSize: 14,
      fontStyle: 'bold',
      fontFamily: 'system-ui, sans-serif',
      padding: 7,
      fill: textColorOn(author.color),
    }),
  );
  // Centre the name on the marker position.
  label.offset({ x: label.width() / 2, y: label.height() / 2 });
  group.setAttr('labelSize', { w: label.width() / 2, h: label.height() / 2 });
  group.add(arrow, label);
  return group;
}

/**
 * Where to put the marker for a spot outside the view: on the line from the middle of the view
 * towards the spot, just inside the edge. `angle` points from the marker to the spot (radians).
 * Undefined when the spot is visible.
 */
export function edgeMarkerPosition(
  point: { x: number; y: number },
  view: { width: number; height: number },
  inset: number,
): { position: { x: number; y: number }; angle: number } | undefined {
  if (point.x >= 0 && point.y >= 0 && point.x <= view.width && point.y <= view.height) {
    return undefined;
  }
  const cx = view.width / 2;
  const cy = view.height / 2;
  const dx = point.x - cx;
  const dy = point.y - cy;
  const halfW = Math.max(1, cx - inset);
  const halfH = Math.max(1, cy - inset);
  // Shrink the direction until it touches the inset rectangle.
  const t = Math.min(
    dx === 0 ? Infinity : halfW / Math.abs(dx),
    dy === 0 ? Infinity : halfH / Math.abs(dy),
  );
  return { position: { x: cx + dx * t, y: cy + dy * t }, angle: Math.atan2(dy, dx) };
}
