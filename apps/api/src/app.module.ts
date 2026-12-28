import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccessGuard } from './common/access.guard.js';
import { ConfigModule } from '@nestjs/config';
import { validateEnv } from './config/config.schema.js';
import { DatabaseModule } from './db/database.module.js';
import { RedisModule } from './common/redis.module.js';
import { CatalogModule } from './modules/catalog/catalog.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { StaffModule } from './modules/staff/staff.module.js';
import { ProfileModule } from './modules/profile/profile.module.js';
import { RetentionModule } from './modules/retention/retention.module.js';
import { AssistantModule } from './modules/assistant/assistant.module.js';
import { DealsModule } from './modules/deals/deals.module.js';
import { PurchasesModule } from './modules/purchases/purchases.module.js';
import { AiModerationModule } from './modules/moderation/moderation.module.js';
import { PromotionsModule } from './modules/promotions/promotions.module.js';
import { SubscriptionsModule } from './modules/subscriptions/subscriptions.module.js';
import { AlertsModule } from './modules/alerts/alerts.module.js';
import { MediaModule } from './modules/media/media.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { MessagingModule } from './modules/messaging/messaging.module.js';
import { FavoritesModule } from './modules/favorites/favorites.module.js';
import { ReviewsModule } from './modules/reviews/reviews.module.js';
import { AdsModule } from './modules/ads/ads.module.js';
import { WalletModule } from './modules/wallet/wallet.module.js';
import { BannersModule } from './modules/banners/banners.module.js';
import { CheckoutModule } from './modules/checkout/checkout.module.js';
import { ComplaintsModule } from './modules/complaints/complaints.module.js';
import { HealthController } from './health/health.controller.js';
import { ClientErrorsController } from './modules/client-errors/client-errors.controller.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      // Throws on a missing or malformed variable, aborting boot.
      validate: validateEnv,
    }),
    DatabaseModule,
    RedisModule,
    CatalogModule,
    AuthModule,
    StaffModule,
    ProfileModule,
    RetentionModule,
    AssistantModule,
    DealsModule,
    PurchasesModule,
    AiModerationModule,
    PromotionsModule,
    SubscriptionsModule,
    AlertsModule,
    MediaModule,
    NotificationsModule,
    MessagingModule,
    FavoritesModule,
    ReviewsModule,
    AdsModule,
    WalletModule,
    BannersModule,
    CheckoutModule,
    ComplaintsModule,
  ],
  controllers: [HealthController, ClientErrorsController],
  // Session and staff access are settled before any body is validated (API-01,
  // API-02, SEC-02).
  providers: [{ provide: APP_GUARD, useClass: AccessGuard }],
})
export class AppModule {}
