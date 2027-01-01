import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { type Fetch, googleTokenSource, type TokenSource } from '../../common/google-token.js';

/** Where listing photos live (P1-03). */
export interface ObjectStore {
  put(key: string, bytes: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
}

/**
 * Private S3 bucket. The ECS task role may only Put/Get under media/ in this
 * bucket (infra/terraform/modules/media). Objects are immutable: an id is
 * never reused, so they are cached for a year.
 */
export class S3ObjectStore implements ObjectStore {
  private readonly s3: S3Client;

  constructor(
    private readonly bucket: string,
    region: string,
    client?: S3Client,
  ) {
    this.s3 = client ?? new S3Client({ region });
  }

  async put(key: string, bytes: Buffer, contentType: string): Promise<void> {
    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: bytes,
        ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      const out = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      const body = out.Body;
      if (!body) return null;
      return Buffer.from(await body.transformToByteArray());
    } catch (e) {
      if ((e as { name?: string }).name === 'NoSuchKey') return null;
      throw e;
    }
  }
}

/**
 * Private Cloud Storage bucket (Google Cloud). The Cloud Run service account
 * may only create and read objects in this bucket. Same contract as S3: an id
 * is never reused, so objects are cached for a year.
 */
export class GcsObjectStore implements ObjectStore {
  constructor(
    private readonly bucket: string,
    private readonly token: TokenSource = googleTokenSource(),
    private readonly fetcher: Fetch = fetch,
  ) {}

  private url(base: string): string {
    return `https://storage.googleapis.com/${base}/b/${encodeURIComponent(this.bucket)}/o`;
  }

  async put(key: string, bytes: Buffer, contentType: string): Promise<void> {
    // Multipart, so the cache header is stored together with the bytes.
    const boundary = `nhonga-${Date.now().toString(36)}`;
    const meta = JSON.stringify({
      name: key,
      contentType,
      cacheControl: 'public, max-age=31536000, immutable',
    });
    const body = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`,
      ),
      bytes,
      Buffer.from(`\r\n--${boundary}--`),
    ]);
    const res = await this.fetcher(`${this.url('upload/storage/v1')}?uploadType=multipart`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${await this.token()}`,
        'content-type': `multipart/related; boundary=${boundary}`,
      },
      body,
    });
    if (!res.ok) throw new Error(`gcs put: HTTP ${res.status}`);
  }

  async get(key: string): Promise<Buffer | null> {
    const res = await this.fetcher(
      `${this.url('storage/v1')}/${encodeURIComponent(key)}?alt=media`,
      { headers: { authorization: `Bearer ${await this.token()}` } },
    );
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`gcs get: HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
}

/**
 * Where photos go. MEDIA_STORE=gcs: Google Cloud Storage; otherwise S3. With
 * no MEDIA_BUCKET there is no store and bytes stay in Postgres.
 */
export function objectStoreFromEnv(env = process.env): ObjectStore | null {
  const bucket = env['MEDIA_BUCKET'];
  if (!bucket) return null;
  if (env['MEDIA_STORE'] === 'gcs') return new GcsObjectStore(bucket);
  return new S3ObjectStore(bucket, env['AWS_REGION'] ?? env['AWS_DEFAULT_REGION'] ?? 'af-south-1');
}
