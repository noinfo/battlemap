import { clampGridSize, type GridSize } from './model.js';

/**
 * Scenes (maps): each has its own map size, background picture and grid look. Tokens and
 * drawings carry a `sceneId`.
 *
 * Backwards compatibility: rooms from before scenes have no `scenes` entries and no `sceneId`
 * on tokens/drawings. All of that belongs to the default scene "main" ("Map 1"), whose map
 * size comes from the old `settings.grid`. Nothing has to be rewritten – old rooms just work.
 */
export const DEFAULT_SCENE_ID = 'main';
export const DEFAULT_SCENE_NAME = 'Map 1';

/** Background picture of a scene, placed on the board (board pixels; one square = 50 px). */
export interface SceneBackground {
  url: string;
  /** Picture size in its own pixels. */
  width: number;
  height: number;
  /** Board position of the picture's top-left corner. */
  x: number;
  y: number;
  /** Board pixels per picture pixel. */
  scale: number;
}

/** Look of the grid lines and square labels. */
export interface GridStyle {
  color: string;
  /** 0 = hidden, 1 = fully visible. */
  opacity: number;
}

export const DEFAULT_GRID_STYLE: GridStyle = { color: '#c9c2b4', opacity: 1 };
/** Over a picture, a darker, half-visible grid reads best as a starting point. */
export const BACKGROUND_GRID_STYLE: GridStyle = { color: '#000000', opacity: 0.35 };

export interface Scene {
  id: string;
  name: string;
  createdAt: number;
  grid: GridSize;
  background?: SceneBackground;
  gridStyle?: GridStyle;
  /**
   * Fog of war (marks live in the `fog` map). Missing = off and never chosen: fog switches on
   * by itself once the map gets a picture (D15). `false` = the GM switched it off.
   */
  fog?: boolean;
}

export const SCENE_NAME_MAX = 40;

/** Scene of a token or drawing; items from before scenes belong to the default scene. */
export function sceneOf(item: { sceneId?: string }): string {
  return item.sceneId ?? DEFAULT_SCENE_ID;
}

export function defaultScene(legacyGrid?: Partial<GridSize>): Scene {
  return {
    id: DEFAULT_SCENE_ID,
    name: DEFAULT_SCENE_NAME,
    createdAt: 0,
    grid: clampGridSize(legacyGrid),
  };
}

function finite(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n);
}

/** Repairs a stored scene (wrong types, out-of-range values) instead of failing. */
export function sanitizeScene(raw: Partial<Scene> & { id: string }): Scene {
  const scene: Scene = {
    id: raw.id,
    name: (typeof raw.name === 'string' && raw.name.trim()) || DEFAULT_SCENE_NAME,
    createdAt: finite(raw.createdAt) ? raw.createdAt : 0,
    grid: clampGridSize(raw.grid),
  };
  const bg = raw.background;
  if (
    bg &&
    typeof bg.url === 'string' &&
    finite(bg.width) &&
    finite(bg.height) &&
    finite(bg.scale) &&
    bg.scale > 0
  ) {
    scene.background = {
      url: bg.url,
      width: bg.width,
      height: bg.height,
      x: finite(bg.x) ? bg.x : 0,
      y: finite(bg.y) ? bg.y : 0,
      scale: bg.scale,
    };
  }
  const style = raw.gridStyle;
  if (style && typeof style.color === 'string') {
    scene.gridStyle = {
      color: style.color,
      opacity: finite(style.opacity) ? Math.min(1, Math.max(0, style.opacity)) : 1,
    };
  }
  if (typeof raw.fog === 'boolean') scene.fog = raw.fog;
  return scene;
}

/**
 * The scenes of a room, oldest first. A room without stored scenes (created before scenes
 * existed, or brand new) has exactly the default scene.
 */
export function resolveScenes(
  stored: Iterable<Partial<Scene> & { id: string }>,
  legacyGrid?: Partial<GridSize>,
): Scene[] {
  const scenes = [...stored].map(sanitizeScene);
  if (scenes.length === 0) return [defaultScene(legacyGrid)];
  return scenes.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
}

/** The stored active scene if it still exists, otherwise the first scene. */
export function resolveActiveSceneId(scenes: Scene[], stored: unknown): string {
  if (typeof stored === 'string' && scenes.some((s) => s.id === stored)) return stored;
  return scenes[0]?.id ?? DEFAULT_SCENE_ID;
}

export function gridStyleOf(scene: Scene): GridStyle {
  return scene.gridStyle ?? (scene.background ? BACKGROUND_GRID_STYLE : DEFAULT_GRID_STYLE);
}
