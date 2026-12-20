import { Global, Module } from '@nestjs/common';
import { AssistantModule } from '../assistant/assistant.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AiModerationService, PHOTO_MODERATOR } from './ai-moderation.service.js';
import { ModerationController } from './moderation.controller.js';
import { photoModeratorFromEnv } from './photo-moderator.js';

// AI-09: photo checks, word rules and AI judgements, and the team's queue.
// Global so listings, messages and complaints can feed it without each
// module importing it (and without import cycles).
@Global()
@Module({
  imports: [AssistantModule, NotificationsModule],
  controllers: [ModerationController],
  providers: [
    AiModerationService,
    { provide: PHOTO_MODERATOR, useFactory: () => photoModeratorFromEnv() },
  ],
  exports: [AiModerationService],
})
export class AiModerationModule {}
