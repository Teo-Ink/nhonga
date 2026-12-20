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

export function photoModeratorFromEnv(env: NodeJS.ProcessEnv = process.env): PhotoModerator {
  if (env['PHOTO_MODERATION'] !== 'rekognition') return new NoPhotoModerator();
  const region = env['REKOGNITION_REGION']?.trim() || 'eu-west-1';
  return new RekognitionPhotoModerator(new RekognitionClient({ region }));
}
