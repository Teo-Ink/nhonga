import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  GcsObjectStore,
  objectStoreFromEnv,
  S3ObjectStore,
} from '../modules/media/object-store.js';
import {
  NoPhotoModerator,
  photoModeratorFromEnv,
  RekognitionPhotoModerator,
  visionLabels,
  visionUrl,
  VisionPhotoModerator,
} from '../modules/moderation/photo-moderator.js';
import { type Fetch, googleTokenSource } from './google-token.js';
import { trustedHops } from './trusted-hops.js';

// The same app on Google Cloud (GCP-01): storage, photo checks and the token
// they use. No network: `fetch` is stood in for.

type Call = { url: string; init: RequestInit | undefined };
function fake(answers: Array<(c: Call) => Response>): { fetcher: Fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetcher = (async (input: unknown, init?: RequestInit) => {
    const c = { url: String(input), init };
    calls.push(c);
    return answers[Math.min(calls.length - 1, answers.length - 1)]!(c);
  }) as Fetch;
  return { fetcher, calls };
}
const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('Google access token', () => {
  it('comes from the metadata server and is reused until a minute before it lapses', async () => {
    let now = 1_000_000;
    const { fetcher, calls } = fake([
      () => json({ access_token: 'one', expires_in: 600 }),
      () => json({ access_token: 'two', expires_in: 600 }),
    ]);
    const token = googleTokenSource(fetcher, () => now);
    expect(await token()).toBe('one');
    expect(await token()).toBe('one');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toContain('metadata.google.internal');
    expect((calls[0]!.init!.headers as Record<string, string>)['Metadata-Flavor']).toBe('Google');
    now += 541_000;
    expect(await token()).toBe('two');
  });

  it('fails loudly when there is none (not on Google Cloud)', async () => {
    const { fetcher } = fake([() => new Response('no', { status: 404 })]);
    await expect(googleTokenSource(fetcher)()).rejects.toThrow('google token: HTTP 404');
  });
});

describe('photos in Cloud Storage', () => {
  const token = async (): Promise<string> => 'tok';

  it('stores the bytes with their type and a year of cache, under the key given', async () => {
    const { fetcher, calls } = fake([() => json({ name: 'media/a b.jpg' })]);
    await new GcsObjectStore('nhonga-media', token, fetcher).put(
      'media/a b.jpg',
      Buffer.from('JPEGBYTES'),
      'image/jpeg',
    );
    const c = calls[0]!;
    expect(c.url).toBe(
      'https://storage.googleapis.com/upload/storage/v1/b/nhonga-media/o?uploadType=multipart',
    );
    const headers = c.init!.headers as Record<string, string>;
    expect(headers['authorization']).toBe('Bearer tok');
    const body = (c.init!.body as Buffer).toString('latin1');
    expect(body).toContain('"name":"media/a b.jpg"');
    expect(body).toContain('"cacheControl":"public, max-age=31536000, immutable"');
    expect(body).toContain('Content-Type: image/jpeg\r\n\r\nJPEGBYTES\r\n--');
  });

  it('reads them back, says null for a missing one, and throws on anything else', async () => {
    const { fetcher, calls } = fake([
      () => new Response(Buffer.from('BYTES')),
      () => new Response('', { status: 404 }),
      () => new Response('', { status: 403 }),
    ]);
    const store = new GcsObjectStore('nhonga-media', token, fetcher);
    expect((await store.get('media/x/y.jpg'))?.toString()).toBe('BYTES');
    expect(calls[0]!.url).toBe(
      'https://storage.googleapis.com/storage/v1/b/nhonga-media/o/media%2Fx%2Fy.jpg?alt=media',
    );
    expect(await store.get('media/none.jpg')).toBeNull();
    await expect(store.get('media/x.jpg')).rejects.toThrow('gcs get: HTTP 403');
    const { fetcher: bad } = fake([() => new Response('', { status: 500 })]);
    await expect(
      new GcsObjectStore('b', token, bad).put('k', Buffer.from('x'), 'image/png'),
    ).rejects.toThrow('gcs put: HTTP 500');
  });

  it('is chosen by MEDIA_STORE; S3 stays the default', () => {
    expect(objectStoreFromEnv({})).toBeNull();
    expect(objectStoreFromEnv({ MEDIA_BUCKET: 'b' })).toBeInstanceOf(S3ObjectStore);
    expect(objectStoreFromEnv({ MEDIA_BUCKET: 'b', MEDIA_STORE: 'gcs' })).toBeInstanceOf(
      GcsObjectStore,
    );
    expect(objectStoreFromEnv({ MEDIA_STORE: 'gcs' })).toBeNull();
  });
});

describe('photo checks with Cloud Vision', () => {
  const token = async (): Promise<string> => 'tok';
  const photo = (): Promise<Buffer> =>
    sharp({ create: { width: 40, height: 30, channels: 3, background: '#888' } })
      .png()
      .toBuffer();
  const answer = (adult: string, violence: string, labels: Array<[string, number]> = []) => ({
    responses: [
      {
        safeSearchAnnotation: { adult, violence, racy: 'VERY_LIKELY' },
        labelAnnotations: labels.map(([description, score]) => ({ description, score })),
      },
    ],
  });

  it('blocks nudity and violence, sends weapons and gambling to the team, lets the rest pass', async () => {
    const run = async (a: unknown): Promise<unknown> => {
      const { fetcher } = fake([() => json(a)]);
      return new VisionPhotoModerator(token, fetcher).check(await photo());
    };
    expect(await run(answer('VERY_LIKELY', 'UNLIKELY'))).toMatchObject({
      verdict: 'block',
      checked: true,
      reasons: ['nudez ou conteúdo sexual explícito'],
    });
    expect(await run(answer('UNLIKELY', 'LIKELY'))).toMatchObject({ verdict: 'block' });
    expect(await run(answer('UNLIKELY', 'UNLIKELY', [['Firearm', 0.93]]))).toMatchObject({
      verdict: 'review',
      reasons: ['armas'],
    });
    expect(await run(answer('UNLIKELY', 'UNLIKELY', [['Slot machine', 0.9]]))).toMatchObject({
      verdict: 'review',
    });
    // Swimwear ("racy"), a doubtful answer and a weak label are not enough.
    expect(
      await run(
        answer('POSSIBLE', 'POSSIBLE', [
          ['Gun', 0.6],
          ['Shoe', 0.99],
        ]),
      ),
    ).toEqual({
      verdict: 'allow',
      reasons: [],
      checked: true,
    });
  });

  it('sends a small JPEG once, with both kinds of check asked for', async () => {
    const { fetcher, calls } = fake([() => json(answer('UNLIKELY', 'UNLIKELY'))]);
    await new VisionPhotoModerator(token, fetcher).check(await photo());
    expect(calls).toHaveLength(1);
    const sent = JSON.parse(String(calls[0]!.init!.body)) as {
      requests: Array<{ image: { content: string }; features: Array<{ type: string }> }>;
    };
    expect(sent.requests[0]!.features.map((f) => f.type)).toEqual([
      'SAFE_SEARCH_DETECTION',
      'LABEL_DETECTION',
    ]);
    expect(Buffer.from(sent.requests[0]!.image.content, 'base64').subarray(0, 2)).toEqual(
      Buffer.from([0xff, 0xd8]),
    );
  });

  it('a failed check never blocks a seller', async () => {
    for (const bad of [
      () => new Response('', { status: 503 }),
      () => json({ responses: [{ error: { message: 'quota' } }] }),
    ]) {
      const { fetcher } = fake([bad]);
      expect(await new VisionPhotoModerator(token, fetcher).check(await photo())).toEqual({
        verdict: 'allow',
        reasons: [],
        checked: false,
      });
    }
    expect(visionLabels({})).toEqual([]);
  });

  it('is chosen by PHOTO_MODERATION', () => {
    expect(photoModeratorFromEnv({})).toBeInstanceOf(NoPhotoModerator);
    expect(photoModeratorFromEnv({ PHOTO_MODERATION: 'vision' })).toBeInstanceOf(
      VisionPhotoModerator,
    );
    expect(photoModeratorFromEnv({ PHOTO_MODERATION: 'rekognition' })).toBeInstanceOf(
      RekognitionPhotoModerator,
    );
  });
});

describe('the client address behind a load balancer', () => {
  it('trusts one hop unless told otherwise, and never a nonsense number', () => {
    expect(trustedHops({})).toBe(1);
    expect(trustedHops({ TRUST_PROXY_HOPS: '2' })).toBe(2);
    for (const bad of ['0', '-1', '9', 'true', '1.5', '']) {
      expect(trustedHops({ TRUST_PROXY_HOPS: bad })).toBe(1);
    }
  });

  it('keeps the photos in the European Union, as the privacy policy says', () => {
    expect(visionUrl('nhonga-1')).toBe(
      'https://eu-vision.googleapis.com/v1/projects/nhonga-1/locations/eu/images:annotate',
    );
    expect(visionUrl('')).toBe('https://eu-vision.googleapis.com/v1/images:annotate');
  });
});
