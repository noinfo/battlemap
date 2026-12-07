import { Injectable } from '@angular/core';
import {
  API_PATH,
  MAP_IMAGE_MAX_SIDE,
  MAX_UPLOAD_BYTES,
  TOKEN_IMAGE_SIZE,
  type GmErrorCode,
  type GmRequest,
  type GmStatusResponse,
  type ImageUploadResponse,
  type MeResponse,
  type MyRoomsResponse,
  type RoomStatusResponse,
} from '@battlemap/shared';

export type GmResult = { ok: true } | { ok: false; error: GmErrorCode | 'network' };

const GM_FLAG_KEY = (roomId: string) => `battlemap:gm:${roomId}`;

/**
 * Asks the server who this browser belongs to (D20). 'no-access' when the invite gate turns it
 * away (access ended), 'unknown' when the server can't be asked (offline).
 */
export async function fetchMe(): Promise<MeResponse | 'no-access' | 'unknown'> {
  try {
    const res = await fetch(`${API_PATH}/me`);
    if (res.status === 401) return 'no-access';
    return res.ok ? ((await res.json()) as MeResponse) : 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * When the server says this browser has no access any more (the GM locked it out or signed it
 * out), reload: the server then shows its "private" page instead of the app.
 */
export async function reloadIfAccessEnded(): Promise<MeResponse | 'unknown'> {
  const me = await fetchMe();
  if (me !== 'no-access') return me;
  location.reload();
  return 'unknown';
}

/** Talks to the server's small HTTP API (GM password, image uploads). */
@Injectable({ providedIn: 'root' })
export class ApiService {
  /** Whether a room with this (valid) id exists already. Throws if the server can't be asked. */
  async roomExists(roomId: string, signal?: AbortSignal): Promise<boolean> {
    const res = await fetch(`${API_PATH}/rooms/${roomId}`, { signal });
    if (!res.ok) throw new Error(`Room check failed: ${res.status}`);
    return ((await res.json()) as RoomStatusResponse).exists;
  }

  /** The rooms this person joined on any device (D20); undefined if the server can't be asked. */
  async myRooms(): Promise<MyRoomsResponse['rooms'] | undefined> {
    try {
      const res = await fetch(`${API_PATH}/me/rooms`);
      return res.ok ? ((await res.json()) as MyRoomsResponse).rooms : undefined;
    } catch {
      return undefined;
    }
  }

  /** Removes a room from this person's list on all devices (the room itself stays). */
  async forgetMyRoom(roomId: string): Promise<void> {
    await fetch(`${API_PATH}/me/rooms/${roomId}`, { method: 'DELETE' }).catch(() => undefined);
  }

  async gmStatus(roomId: string): Promise<GmStatusResponse> {
    const res = await fetch(`${API_PATH}/rooms/${roomId}/gm`);
    if (!res.ok) throw new Error(`GM status failed: ${res.status}`);
    return (await res.json()) as GmStatusResponse;
  }

  async gm(roomId: string, request: GmRequest): Promise<GmResult> {
    try {
      const res = await fetch(`${API_PATH}/rooms/${roomId}/gm`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(request),
      });
      if (res.ok) {
        rememberGm(roomId, true);
        return { ok: true };
      }
      const body = (await res.json().catch(() => ({}))) as { error?: GmErrorCode };
      return { ok: false, error: body.error ?? 'network' };
    } catch {
      return { ok: false, error: 'network' };
    }
  }

  isRememberedGm(roomId: string): boolean {
    try {
      return localStorage.getItem(GM_FLAG_KEY(roomId)) === '1';
    } catch {
      return false;
    }
  }

  /** Remembers on this device what the server says about the person's GM role (D20). */
  rememberGm(roomId: string, isGm = true): void {
    rememberGm(roomId, isGm);
  }

  /**
   * Stops being GM here, and on the person's other devices (D20). False if the server didn't take
   * it: then nothing changes, or the other devices (and this one when reopened) would make the
   * person GM again.
   */
  async forgetGm(roomId: string): Promise<boolean> {
    const request: GmRequest = { action: 'leave' };
    const ok = await fetch(`${API_PATH}/rooms/${roomId}/gm`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    }).then(
      (res) => res.ok,
      () => false,
    );
    if (ok) rememberGm(roomId, false);
    return ok;
  }

  /** Uploads a map picture for a scene background. */
  async uploadMapImage(roomId: string, file: Blob): Promise<UploadedMap> {
    const { blob, width, height } = await toMapImage(file);
    if (blob.size > MAX_UPLOAD_BYTES) throw new Error('Picture is too large');
    const res = await fetch(`${API_PATH}/rooms/${roomId}/images`, {
      method: 'POST',
      headers: { 'content-type': blob.type || 'application/octet-stream' },
      body: blob,
    });
    if (!res.ok) throw new Error(`Upload failed: ${res.status}`);
    return { url: ((await res.json()) as ImageUploadResponse).url, width, height };
  }

  /**
   * Cuts the chosen square out of the picture (centred square if none given), scales it down
   * and uploads it. Returns its URL.
   */
  async uploadTokenImage(roomId: string, file: Blob, crop?: CropRect): Promise<string> {
    const blob = await toSquareImage(file, TOKEN_IMAGE_SIZE, crop);
    if (blob.size > MAX_UPLOAD_BYTES) throw new Error('Picture is too large');
    const res = await fetch(`${API_PATH}/rooms/${roomId}/images`, {
      method: 'POST',
      headers: { 'content-type': blob.type || 'application/octet-stream' },
      body: blob,
    });
    if (!res.ok) throw new Error(`Upload failed: ${res.status}`);
    return ((await res.json()) as ImageUploadResponse).url;
  }
}

export interface UploadedMap {
  url: string;
  width: number;
  height: number;
}

/** iPad Safari refuses canvases larger than about 16.7 million pixels. */
const MAX_CANVAS_PIXELS = 16_000_000;
/**
 * Web servers in front of the app often refuse request bodies over 1 MB (nginx default), so
 * map pictures are compressed until they fit comfortably below that.
 */
const MAP_TARGET_BYTES = 950 * 1024;

/**
 * Scales a map picture down (long side ≤ 4096 px, canvas-safe on iPads) and re-encodes it,
 * stepping quality and size down until it is small enough to upload anywhere.
 */
async function toMapImage(file: Blob): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const encodeAt = async (maxSide: number, quality: number) => {
    const bySide = maxSide / Math.max(bitmap.width, bitmap.height);
    const byPixels = Math.sqrt(MAX_CANVAS_PIXELS / (bitmap.width * bitmap.height));
    const scale = Math.min(1, bySide, byPixels);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not available');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, width, height);
    const encode = (type: string, q: number) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, q));
    // WebP keeps maps small; browsers without WebP encoding (older Safari) get JPEG.
    const webp = await encode('image/webp', quality);
    const blob = webp && webp.type === 'image/webp' ? webp : await encode('image/jpeg', quality);
    canvas.width = canvas.height = 0; // free memory right away (matters on iPads)
    if (!blob) throw new Error('Could not convert picture');
    return { blob, width, height };
  };
  try {
    const steps: [number, number][] = [
      [MAP_IMAGE_MAX_SIDE, 0.85],
      [MAP_IMAGE_MAX_SIDE, 0.7],
      [3072, 0.7],
      [2048, 0.7],
      [1536, 0.65],
    ];
    let result = await encodeAt(...steps[0]!);
    for (const step of steps.slice(1)) {
      if (result.blob.size <= MAP_TARGET_BYTES) break;
      result = await encodeAt(...step);
    }
    return result;
  } finally {
    bitmap.close();
  }
}

function rememberGm(roomId: string, isGm: boolean): void {
  try {
    if (isGm) localStorage.setItem(GM_FLAG_KEY(roomId), '1');
    else localStorage.removeItem(GM_FLAG_KEY(roomId));
  } catch {
    // ignore: GM login just won't be remembered
  }
}

export interface CropRect {
  x: number;
  y: number;
  size: number;
}

async function toSquareImage(file: Blob, size: number, crop?: CropRect): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const fallback = Math.min(bitmap.width, bitmap.height);
  const side = Math.round(crop?.size ?? fallback);
  const sx = Math.round(crop?.x ?? (bitmap.width - side) / 2);
  const sy = Math.round(crop?.y ?? (bitmap.height - side) / 2);
  const target = Math.min(size, side);
  const canvas = document.createElement('canvas');
  canvas.width = target;
  canvas.height = target;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not available');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, target, target);
  bitmap.close();
  // WebP where the browser can encode it; otherwise PNG (the server sniffs the real type).
  const webp = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/webp', 0.85),
  );
  if (webp && webp.type === 'image/webp') return webp;
  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!png) throw new Error('Could not convert picture');
  return png;
}
