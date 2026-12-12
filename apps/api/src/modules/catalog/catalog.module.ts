import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { FavoritesModule } from '../favorites/favorites.module.js';
import { CatalogController } from './catalog.controller.js';
import { ModerationService } from './moderation.service.js';
import { CatalogService } from './catalog.service.js';
import { ListingExpiry } from './listing-expiry.js';

@Module({
  imports: [MediaModule, AuthModule, NotificationsModule, FavoritesModule],
  controllers: [CatalogController],
  providers: [CatalogService, ListingExpiry, ModerationService],
  exports: [CatalogService],
})
export class CatalogModule {}
