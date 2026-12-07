import { Module } from '@nestjs/common';
import { RetentionService } from './retention.service.js';

// Scheduled purges for the retention periods the privacy policy states
// (PRIV-01). Run by the jobs task; no routes.
@Module({ providers: [RetentionService], exports: [RetentionService] })
export class RetentionModule {}
