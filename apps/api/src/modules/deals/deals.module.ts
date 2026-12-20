import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AssistantModule } from '../assistant/assistant.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { DealsController } from './deals.controller.js';
import { DealsService } from './deals.service.js';

// AI-08: Modo IA top 5 with the free-appearance limit, and price offers.
@Module({
  imports: [AuthModule, AssistantModule, CatalogModule, NotificationsModule],
  controllers: [DealsController],
  providers: [DealsService],
})
export class DealsModule {}
