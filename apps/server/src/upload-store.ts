import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

export type ImageType = 'png' | 'jpeg' | 'webp';

export const IMAGE_MIME: Record<ImageType, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

/** Detect the image type from its first bytes; never trust the client's content type. */
export function sniffImageType(data: Uint8Array): ImageType | undefined {
  if (
    data.length > 8 &&
    data[0] === 0x89 &&
    data[1] === 0x50 &&
    data[2] === 0x4e &&
    data[3] === 0x47
  ) {
    return 'png';
  }
  if (data.length > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'jpeg';
  if (
    data.length > 12 &&
    Buffer.from(data.subarray(0, 4)).toString('ascii') === 'RIFF' &&
    Buffer.from(data.subarray(8, 12)).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return undefined;
}

const FILE_PATTERN = /^[a-f0-9]{64}\.(png|jpeg|webp)$/;

/**
 * Uploads are open to anyone with the URL, so their total size is capped: a flood of pictures must
 * never fill the disk, because room saves would then fail. Well below the 10 GB Uberspace quota.
 */
export const MAX_TOTAL_UPLOAD_BYTES = 2 * 1024 ** 3;

/** Uploaded images per room: data/uploads/<room>/<sha256>.<ext> (content-addressed, deduplicated). */
export class UploadStore {
  readonly uploadsDir: string;
  private usedBytes = 0;

  constructor(
    dataDir: string,
    private readonly maxTotalBytes = MAX_TOTAL_UPLOAD_BYTES,
  ) {
    this.uploadsDir = path.join(dataDir, 'uploads');
    fs.mkdirSync(this.uploadsDir, { recursive: true });
    for (const entry of fs.readdirSync(this.uploadsDir, { recursive: true, withFileTypes: true })) {
      if (entry.isFile())
        this.usedBytes += fs.statSync(path.join(entry.parentPath, entry.name)).size;
    }
  }

  /** Returns the file name, or undefined if the upload space is full. */
  async save(roomId: string, data: Uint8Array, type: ImageType): Promise<string | undefined> {
    const name = `${crypto.createHash('sha256').update(data).digest('hex')}.${type}`;
    const dir = path.join(this.uploadsDir, roomId);
    const target = path.join(dir, name);
    if (fs.existsSync(target)) return name;
    if (this.usedBytes + data.length > this.maxTotalBytes) {
      console.error(`Upload refused for room ${roomId}: upload space full`);
      return undefined;
    }
    await fsp.mkdir(dir, { recursive: true });
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    await fsp.writeFile(tmp, data);
    await fsp.rename(tmp, target);
    this.usedBytes += data.length;
    return name;
  }

  /** Resolves a stored file; undefined for anything that isn't a valid upload name. */
  resolve(roomId: string, fileName: string): { file: string; type: ImageType } | undefined {
    if (!FILE_PATTERN.test(fileName)) return undefined;
    const type = fileName.slice(fileName.lastIndexOf('.') + 1) as ImageType;
    return { file: path.join(this.uploadsDir, roomId, fileName), type };
  }
}
