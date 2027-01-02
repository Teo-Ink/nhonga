// Photo checks with Amazon Rekognition (AI-09).
//
// Rekognition is not offered in Cape Town (af-south-1), where Nhonga runs, so
// the call goes to another AWS region (REKOGNITION_REGION, Ireland by default).
// Only a small JPEG copy is sent; AWS does not keep it. Without
// PHOTO_MODERATION=rekognition nothing is sent and every photo passes.
import {
  DetectModerationLabelsCommand,
  RekognitionClient,
  type ModerationLabel,
} from '@aws-sdk/client-rekognition';
import { Logger } from '@nestjs/common';
import sharp from 'sharp';
import { type Fetch, googleTokenSource, type TokenSource } from '../../common/google-token.js';
import { classifyPhoto, type PhotoLabel, type Verdict } from './moderation-rules.js';

export interface PhotoCheck {
  verdict: Verdict;
  reasons: string[];
  /** False when no check ran (switched off, or the service failed). */
  checked: boolean;
}

export interface PhotoModerator {
  check(bytes: Buffer): Promise<PhotoCheck>;
}

const PASS: PhotoCheck = { verdict: 'allow', reasons: [], checked: false };

/** No checks: every photo passes (tests, or before the service is switched on). */
export class NoPhotoModerator implements PhotoModerator {
  async check(): Promise<PhotoCheck> {
    return PASS;
  }
}

/** The part of the AWS client used here, so tests can stand in for it. */
export interface RekognitionLike {
  send(cmd: DetectModerationLabelsCommand): Promise<{ ModerationLabels?: ModerationLabel[] }>;
}

export class RekognitionPhotoModerator implements PhotoModerator {
  private readonly log = new Logger('PhotoModeration');

  constructor(private readonly client: RekognitionLike) {}

  async check(bytes: Buffer): Promise<PhotoCheck> {
    try {
      // Rekognition takes JPEG or PNG up to 5 MB; 1024 px is plenty to judge.
      const jpeg = await sharp(bytes)
        .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 80 })
        .toBuffer();
      const out = await this.client.send(
        new DetectModerationLabelsCommand({ Image: { Bytes: jpeg }, MinConfidence: 60 }),
      );
      const labels: PhotoLabel[] = (out.ModerationLabels ?? []).map((l) => ({
        name: l.Name ?? '',
        parent: l.ParentName ?? '',
        confidence: l.Confidence ?? 0,
      }));
      return { ...classifyPhoto(labels), checked: true };
    } catch (e) {
      // A failed check never blocks a seller; the AI and the team still look.
      this.log.warn(`photo check failed: ${e instanceof Error ? e.name : 'unknown'}`);
      return PASS;
    }
  }
}

// ── Google Cloud Vision ─────────────────────────────────────────────
//
// The same check on Google Cloud (PHOTO_MODERATION=vision). SafeSearch answers
// with a likelihood for nudity and violence; label detection adds weapons and
// gambling. Vision has no label for drugs or hate symbols: there the words of
// the listing, the AI review and the team remain the check.

const LIKELIHOOD: Record<string, number> = {
  VERY_UNLIKELY: 0,
  UNLIKELY: 20,
  POSSIBLE: 50,
  LIKELY: 85,
  VERY_LIKELY: 99,
};

interface VisionAnswer {
  responses?: Array<{
    error?: { message?: string };
    safeSearchAnnotation?: { adult?: string; violence?: string };
    labelAnnotations?: Array<{ description?: string; score?: number }>;
  }>;
}

/** Vision's answer in the words the rules already understand. */
export function visionLabels(answer: VisionAnswer): PhotoLabel[] {
  const r = answer.responses?.[0];
  if (!r) return [];
  const out: PhotoLabel[] = [];
  const safe = r.safeSearchAnnotation ?? {};
  out.push({ name: 'Explicit', parent: '', confidence: LIKELIHOOD[safe.adult ?? ''] ?? 0 });
  out.push({
    name: 'Graphic Violence',
    parent: '',
    confidence: LIKELIHOOD[safe.violence ?? ''] ?? 0,
  });
  for (const l of r.labelAnnotations ?? []) {
    const name = l.description ?? '';
    const confidence = Math.round((l.score ?? 0) * 100);
    if (/\b(gun|firearm|rifle|pistol|revolver|shotgun|ammunition)\b/i.test(name)) {
      out.push({ name: 'Weapons', parent: '', confidence });
    } else if (/\b(gambling|casino|slot machine|roulette)\b/i.test(name)) {
      out.push({ name: 'Gambling', parent: '', confidence });
    }
  }
  return out;
}

/** Photos are checked inside the European Union, as the privacy policy says:
 *  the plain address lets Google pick any region. */
export function visionUrl(project: string): string {
  const where = project ? `projects/${encodeURIComponent(project)}/locations/eu/` : '';
  return `https://eu-vision.googleapis.com/v1/${where}images:annotate`;
}

export class VisionPhotoModerator implements PhotoModerator {
  private readonly log = new Logger('PhotoModeration');

  constructor(
    private readonly token: TokenSource = googleTokenSource(),
    private readonly fetcher: Fetch = fetch,
    private readonly project: string = process.env['GOOGLE_CLOUD_PROJECT'] ?? '',
  ) {}

  async check(bytes: Buffer): Promise<PhotoCheck> {
    try {
      const jpeg = await sharp(bytes)
        .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 80 })
        .toBuffer();
      const res = await this.fetcher(visionUrl(this.project), {
        method: 'POST',
        headers: {
          authorization: `Bearer ${await this.token()}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          requests: [
            {
              image: { content: jpeg.toString('base64') },
              features: [
                { type: 'SAFE_SEARCH_DETECTION' },
                { type: 'LABEL_DETECTION', maxResults: 20 },
              ],
            },
          ],
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const answer = (await res.json()) as VisionAnswer;
      if (answer.responses?.[0]?.error) throw new Error('vision error');
      return { ...classifyPhoto(visionLabels(answer)), checked: true };
    } catch (e) {
      // As with Rekognition: a failed check never blocks a seller.
      this.log.warn(`photo check failed: ${e instanceof Error ? e.message : 'unknown'}`);
      return PASS;
    }
  }
}

export function photoModeratorFromEnv(env: NodeJS.ProcessEnv = process.env): PhotoModerator {
  if (env['PHOTO_MODERATION'] === 'vision') return new VisionPhotoModerator();
  if (env['PHOTO_MODERATION'] !== 'rekognition') return new NoPhotoModerator();
  const region = env['REKOGNITION_REGION']?.trim() || 'eu-west-1';
  return new RekognitionPhotoModerator(new RekognitionClient({ region }));
}
