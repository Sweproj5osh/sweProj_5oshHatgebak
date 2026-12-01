import { randomUUID } from 'node:crypto';
import type { Clock } from '../../shared/clock';
import type { PhotoId } from '../../shared/identifiers';
import { fail, succeed, type Result } from '../../shared/result';
import type { TableAccess } from '../../shared/unit-of-work';
import { PHOTOS_TABLE } from './tables';

/**
 * Photo evidence for a driver's report (FR2.11, task D12): the app sends the picture as base64 text, the server keeps it
 * whole under a photo id and the report names the id. Storage behind a port (ADR-11): until a photo store is chosen the
 * records table holds the bytes, which is why a photo is capped at two megabytes.
 */
export interface StoredPhoto {
  readonly photoId: PhotoId;
  readonly contentType: string;
  readonly content: string;
  readonly storedAt: string;
}

export type PhotoRefusal = 'unsupported type' | 'not an image' | 'photo too large';

export interface PhotoEvidence {
  attach(tables: TableAccess, photo: { readonly content: string; readonly contentType: string }): Promise<Result<PhotoId, PhotoRefusal>>;
  exists(tables: TableAccess, photoId: PhotoId): Promise<boolean>;
}

export const PHOTO_CONTENT_TYPES: readonly string[] = ['image/jpeg', 'image/png'];
export const MAXIMUM_PHOTO_BYTES = 2 * 1024 * 1024;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

export class TablePhotoEvidence implements PhotoEvidence {
  constructor(private readonly clock: Clock) {}

  async attach(tables: TableAccess, photo: { readonly content: string; readonly contentType: string }): Promise<Result<PhotoId, PhotoRefusal>> {
    if (!PHOTO_CONTENT_TYPES.includes(photo.contentType)) {
      return fail('unsupported type');
    }
    if (photo.content === '' || !BASE64.test(photo.content)) {
      return fail('not an image');
    }
    if (Buffer.from(photo.content, 'base64').length > MAXIMUM_PHOTO_BYTES) {
      return fail('photo too large');
    }
    const stored: StoredPhoto = { photoId: randomUUID(), contentType: photo.contentType, content: photo.content, storedAt: this.clock.now().toISOString() };
    await tables.insert(PHOTOS_TABLE, stored.photoId, stored);
    return succeed(stored.photoId);
  }

  async exists(tables: TableAccess, photoId: PhotoId): Promise<boolean> {
    return (await tables.read(PHOTOS_TABLE, photoId)) !== undefined;
  }
}
