import { Injectable } from '@angular/core';
import {
  API_PATH,
  MAX_UPLOAD_BYTES,
  TOKEN_IMAGE_SIZE,
  type GmErrorCode,
  type GmRequest,
  type GmStatusResponse,
  type ImageUploadResponse,
} from '@battlemap/shared';

export type GmResult = { ok: true } | { ok: false; error: GmErrorCode | 'network' };

const GM_FLAG_KEY = (roomId: string) => `battlemap:gm:${roomId}`;

/** Talks to the server's small HTTP API (GM password, image uploads). */
@Injectable({ providedIn: 'root' })
export class ApiService {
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

  forgetGm(roomId: string): void {
    rememberGm(roomId, false);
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
