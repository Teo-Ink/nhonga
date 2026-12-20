import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  NoPhotoModerator,
  RekognitionPhotoModerator,
  photoModeratorFromEnv,
  type RekognitionLike,
} from './photo-moderator.js';

const photo = () =>
  sharp({ create: { width: 64, height: 48, channels: 3, background: '#2a7' } })
    .webp()
    .toBuffer();

describe('photo checks (AI-09)', () => {
  it('is off unless PHOTO_MODERATION=rekognition', () => {
    expect(photoModeratorFromEnv({})).toBeInstanceOf(NoPhotoModerator);
    expect(photoModeratorFromEnv({ PHOTO_MODERATION: 'rekognition' })).toBeInstanceOf(
      RekognitionPhotoModerator,
    );
  });

  it('sends a JPEG copy and reads the labels', async () => {
    let sent: Uint8Array | undefined;
    const client: RekognitionLike = {
      send: async (cmd) => {
        sent = cmd.input.Image?.Bytes;
        return { ModerationLabels: [{ Name: 'Weapons', ParentName: 'Violence', Confidence: 93 }] };
      },
    };
    const r = await new RekognitionPhotoModerator(client).check(await photo());
    expect(r).toEqual({ verdict: 'review', reasons: ['armas'], checked: true });
    expect(Buffer.from(sent!).subarray(0, 2).toString('hex')).toBe('ffd8');
  });

  it('lets the photo pass when the service fails', async () => {
    const client: RekognitionLike = {
      send: async () => {
        throw new Error('ThrottlingException');
      },
    };
    expect(await new RekognitionPhotoModerator(client).check(await photo())).toEqual({
      verdict: 'allow',
      reasons: [],
      checked: false,
    });
  });
});
