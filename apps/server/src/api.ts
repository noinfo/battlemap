import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  API_PATH,
  GM_PASSWORD_MIN_LENGTH,
  isValidRoomId,
  MAX_UPLOAD_BYTES,
  UPLOADS_PATH,
  type GmErrorCode,
  type GmRequest,
  type GmStatusResponse,
  type ImageUploadResponse,
  type MeResponse,
  type MyRoomsResponse,
  type RoomStatusResponse,
} from '@battlemap/shared';
import type { AuthStore, Person } from './auth-store.js';
import { AttemptLimiter, GmStore } from './gm-store.js';
import { clientAddress } from './security.js';
import { IMAGE_MIME, sniffImageType, UploadStore } from './upload-store.js';

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const declared = Number(req.headers['content-length'] ?? 0);
  if (declared > limit) throw new HttpError(413, 'too-large');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, 'too-large');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/**
 * HTTP API (behind the invite gate, D20):
 *   GET  /api/me                     → { person } (who this browser belongs to)
 *   GET  /api/me/rooms               → { rooms } (the rooms this person joined, on any device)
 *   DELETE /api/me/rooms/<room>      removes a room from that list → 204
 *   GET  /api/rooms/<room>           → { exists } (name check when creating a room)
 *   GET  /api/rooms/<room>/gm        → { hasPassword }
 *   POST /api/rooms/<room>/gm        { action: 'claim' | 'login', password } → { ok: true } | { error }
 *                                    (remembered for the person, D20); { action: 'leave' } forgets it
 *   POST /api/rooms/<room>/images    raw image body (png/jpeg/webp) → { url }
 *   GET  /uploads/<room>/<file>      uploaded image
 * Returns false if the request is not for the API.
 */
export function createApiHandler(
  dataDir: string,
  options: { isRoomLoaded?: (roomId: string) => boolean; auth?: AuthStore } = {},
) {
  const gm = new GmStore(dataDir);
  const uploads = new UploadStore(dataDir);
  const limiter = new AttemptLimiter();

  /**
   * A room exists once anything of it is on disk (document, GM password, pictures) or it is
   * open right now. Merely opening a room link without joining leaves nothing behind.
   */
  function roomExists(roomId: string): boolean {
    if (options.isRoomLoaded?.(roomId)) return true;
    const roomsDir = path.join(dataDir, 'rooms');
    return (
      fs.existsSync(path.join(roomsDir, `${roomId}.ydoc`)) ||
      fs.existsSync(path.join(roomsDir, `${roomId}.gm.json`)) ||
      fs.existsSync(path.join(uploads.uploadsDir, roomId))
    );
  }

  function handleRoomStatus(req: IncomingMessage, res: ServerResponse, roomId: string) {
    if (req.method !== 'GET') throw new HttpError(405, 'method-not-allowed');
    const body: RoomStatusResponse = { exists: roomExists(roomId) };
    sendJson(res, 200, body);
  }

  async function handleGm(
    req: IncomingMessage,
    res: ServerResponse,
    roomId: string,
    person: Person | null,
  ) {
    if (req.method === 'GET') {
      const body: GmStatusResponse = { hasPassword: await gm.hasPassword(roomId) };
      sendJson(res, 200, body);
      return;
    }
    if (req.method !== 'POST') throw new HttpError(405, 'method-not-allowed');

    let request: Partial<GmRequest>;
    try {
      request = JSON.parse((await readBody(req, 4096)).toString('utf8')) as Partial<GmRequest>;
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(400, 'bad-request');
    }
    const password = typeof request.password === 'string' ? request.password : '';
    const fail = (status: number, error: GmErrorCode) => sendJson(res, status, { error });
    // GM follows the person to all their devices (D20); without the gate it stays per device.
    const remember = (isGm: boolean) => {
      if (person) options.auth?.setGm(person.id, roomId, isGm);
      sendJson(res, 200, { ok: true });
    };

    if (request.action === 'claim') {
      if (password.length < GM_PASSWORD_MIN_LENGTH) return fail(400, 'too-short');
      return (await gm.claim(roomId, password)) ? remember(true) : fail(409, 'already-set');
    }
    if (request.action === 'login') {
      const key = `${clientAddress(req)}|${roomId}`;
      if (limiter.isBlocked(key)) return fail(429, 'too-many-attempts');
      if (await gm.verify(roomId, password)) return remember(true);
      limiter.recordFailure(key);
      return fail(401, 'wrong-password');
    }
    if (request.action === 'leave') return remember(false);
    throw new HttpError(400, 'bad-request');
  }

  async function handleImageUpload(req: IncomingMessage, res: ServerResponse, roomId: string) {
    if (req.method !== 'POST') throw new HttpError(405, 'method-not-allowed');
    const data = await readBody(req, MAX_UPLOAD_BYTES);
    const type = sniffImageType(data);
    if (!type) throw new HttpError(415, 'unsupported-image');
    const name = await uploads.save(roomId, data, type);
    if (!name) throw new HttpError(507, 'storage-full');
    const body: ImageUploadResponse = { url: `${UPLOADS_PATH}/${roomId}/${name}` };
    sendJson(res, 201, body);
  }

  function serveUpload(
    req: IncomingMessage,
    res: ServerResponse,
    roomId: string,
    fileName: string,
  ) {
    if (req.method !== 'GET' && req.method !== 'HEAD')
      throw new HttpError(405, 'method-not-allowed');
    const resolved = uploads.resolve(roomId, fileName);
    if (!resolved || !fs.existsSync(resolved.file)) throw new HttpError(404, 'not-found');
    res.writeHead(200, {
      'content-type': IMAGE_MIME[resolved.type],
      // Content-addressed file names never change content.
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    // pipeline handles read errors; a bare pipe would crash the process.
    pipeline(fs.createReadStream(resolved.file), res, () => undefined);
  }

  /** `person` is null when the invite gate is off (local development). */
  return async (
    req: IncomingMessage,
    res: ServerResponse,
    person: Person | null = null,
  ): Promise<boolean> => {
    // URL.parse returns null for malformed URLs such as "//" instead of throwing.
    const pathname = URL.parse(req.url ?? '/', 'http://localhost')?.pathname;
    if (pathname === undefined) return false; // the static handler answers 400
    const parts = pathname.split('/').filter(Boolean);
    try {
      if (pathname === `${API_PATH}/me`) {
        if (req.method !== 'GET') throw new HttpError(405, 'method-not-allowed');
        const body: MeResponse = {
          person: person && { id: person.id, name: person.name, admin: person.admin },
        };
        sendJson(res, 200, body);
        return true;
      }
      if (pathname === `${API_PATH}/me/rooms`) {
        if (req.method !== 'GET') throw new HttpError(405, 'method-not-allowed');
        const rooms = person && options.auth ? options.auth.roomsOf(person.id) : [];
        const body: MyRoomsResponse = { rooms };
        sendJson(res, 200, body);
        return true;
      }
      if (pathname.startsWith(`${API_PATH}/me/rooms/`)) {
        const roomId = parts[3];
        if (parts.length !== 4 || !roomId || !isValidRoomId(roomId)) {
          throw new HttpError(404, 'not-found');
        }
        if (req.method !== 'DELETE') throw new HttpError(405, 'method-not-allowed');
        if (person) options.auth?.forgetRoom(person.id, roomId);
        res.writeHead(204, { 'cache-control': 'no-store' }).end();
        return true;
      }
      if (pathname.startsWith(`${API_PATH}/`)) {
        // /api/rooms/<room> or /api/rooms/<room>/<resource>
        const [, rooms, roomId, resource] = parts;
        if (
          rooms !== 'rooms' ||
          !roomId ||
          !isValidRoomId(roomId) ||
          (parts.length !== 3 && parts.length !== 4)
        ) {
          throw new HttpError(404, 'not-found');
        }
        if (resource === undefined) handleRoomStatus(req, res, roomId);
        else if (resource === 'gm') await handleGm(req, res, roomId, person);
        else if (resource === 'images') await handleImageUpload(req, res, roomId);
        else throw new HttpError(404, 'not-found');
        return true;
      }
      if (pathname.startsWith(`${UPLOADS_PATH}/`)) {
        const [, roomId, fileName] = parts;
        if (!roomId || !fileName || !isValidRoomId(roomId) || parts.length !== 3) {
          throw new HttpError(404, 'not-found');
        }
        serveUpload(req, res, roomId, fileName);
        return true;
      }
      return false;
    } catch (err) {
      if (err instanceof HttpError) {
        if (!res.headersSent) sendJson(res, err.status, { error: err.code });
      } else {
        console.error('API error', err);
        if (!res.headersSent) sendJson(res, 500, { error: 'internal' });
      }
      return true;
    }
  };
}
