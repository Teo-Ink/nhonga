import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { FoundersService } from './founders.service.js';
import { SubscriptionsController } from './subscriptions.controller.js';
import { SubscriptionsService } from './subscriptions.service.js';

// The public list of Nhonga Pro plans. Buying one goes through the wallet.
@Module({
  imports: [AuthModule],
  controllers: [SubscriptionsController],
  providers: [SubscriptionsService, FoundersService],
})
export class SubscriptionsModule {}
