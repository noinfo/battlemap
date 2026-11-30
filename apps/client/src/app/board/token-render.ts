import type { Token } from '@battlemap/shared';
import Konva from 'konva';
import { isLightColor, textColorOn } from '../ui/colors';
import { CELL } from './grid-layer';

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

const SELECTION_COLOR = '#2f6fdb';
const TURN_COLOR = '#f2b01e';
const INSET = 3;
const RADIUS = 6;

export interface TokenRenderOptions {
  meId: string;
  selected: boolean;
  /** Whose turn it is in the initiative order: gold ring. */
  hasTurn: boolean;
  /** Called when a token picture finished loading, so the token can be redrawn. */
  onImageLoaded: () => void;
}

/** White and transparent tokens get a grey edge so they don't disappear on the white map. */
const REST_ON_LIGHT = { stroke: '#9e9e9e', strokeWidth: 2, dash: [] as number[] };

function outlineFor(token: Token, meId: string, active: boolean) {
  if (!active || !token.ownerId) {
    return isLightColor(token.color) && !token.image ? REST_ON_LIGHT : OUTLINE.rest;
  }
  return token.ownerId === meId ? OUTLINE.mine : OUTLINE.others;
}

/** Show or hide the ownership outline of a token node ("picked up" state). */
export function setTokenActive(node: Konva.Group, meId: string, active: boolean): void {
  if (node.getAttr('active') === active) return;
  node.setAttr('active', active);
  const token = node.getAttr('token') as Token | undefined;
  const body = node.findOne<Konva.Rect>('.outline');
  if (!token || !body) return;
  const outline = outlineFor(token, meId, active);
  body.setAttrs({ stroke: outline.stroke, strokeWidth: outline.strokeWidth, dash: outline.dash });
}

export function renderTokenContent(
  node: Konva.Group,
  token: Token,
  options: TokenRenderOptions,
): void {
  const outline = outlineFor(token, options.meId, node.getAttr('active') === true);
  node.destroyChildren();
  const size = token.size * CELL;
  const inner = size - INSET * 2;

  if (options.hasTurn) {
    node.add(
      new Konva.Rect({
        x: -4,
        y: -4,
        width: size + 8,
        height: size + 8,
        cornerRadius: RADIUS + 6,
        stroke: TURN_COLOR,
        strokeWidth: 4,
        shadowColor: TURN_COLOR,
        shadowBlur: 12,
        shadowOpacity: 0.9,
        listening: false,
      }),
    );
  }

  if (options.selected) {
    node.add(
      new Konva.Rect({
        x: -1,
        y: -1,
        width: size + 2,
        height: size + 2,
        cornerRadius: RADIUS + 3,
        stroke: SELECTION_COLOR,
        strokeWidth: 3,
        shadowColor: SELECTION_COLOR,
        shadowBlur: 8,
        shadowOpacity: 0.6,
        listening: false,
      }),
    );
  }

  // Background (also catches pointer events for the whole token).
  node.add(
    new Konva.Rect({
      x: INSET,
      y: INSET,
      width: inner,
      height: inner,
      fill: token.color,
      cornerRadius: RADIUS,
      shadowColor: '#000',
      shadowOpacity: token.color === 'transparent' ? 0 : 0.3,
      shadowBlur: 4,
      shadowOffsetY: 1,
    }),
  );

  const image = token.image ? loadImage(token.image, options.onImageLoaded) : undefined;
  if (image) {
    const clip = new Konva.Group({
      clipFunc: (ctx) => {
        ctx.beginPath();
        ctx.roundRect(INSET, INSET, inner, inner, RADIUS);
        ctx.closePath();
      },
      listening: false,
    });
    clip.add(new Konva.Image({ image, x: INSET, y: INSET, width: inner, height: inner }));
    node.add(clip);
  } else {
    node.add(
      new Konva.Text({
        x: 0,
        y: 0,
        width: size,
        height: size,
        text: token.label,
        align: 'center',
        verticalAlign: 'middle',
        fontSize: Math.round(CELL * 0.36 * Math.sqrt(token.size)),
        fontStyle: 'bold',
        fill: textColorOn(token.color),
        // Without a background colour, a light halo keeps the initials readable on any map.
        ...(token.color === 'transparent'
          ? { stroke: '#ffffff', strokeWidth: 3, fillAfterStrokeEnabled: true }
          : {}),
        listening: false,
      }),
    );
  }

  // Outline on top of the picture, so ownership hints are always visible.
  node.add(
    new Konva.Rect({
      name: 'outline',
      x: INSET,
      y: INSET,
      width: inner,
      height: inner,
      cornerRadius: RADIUS,
      stroke: outline.stroke,
      strokeWidth: outline.strokeWidth,
      dash: outline.dash,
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

/* ---------- image cache ---------- */

const images = new Map<string, HTMLImageElement>();

/** Returns the image once loaded; until then undefined (onLoaded fires when it's ready). */
function loadImage(url: string, onLoaded: () => void): HTMLImageElement | undefined {
  let img = images.get(url);
  if (!img) {
    img = new Image();
    img.src = url;
    images.set(url, img);
  }
  if (img.complete && img.naturalWidth > 0) return img;
  img.addEventListener('load', onLoaded, { once: true });
  return undefined;
}
