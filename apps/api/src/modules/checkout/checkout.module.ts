import { Module } from '@nestjs/common';
import { WalletModule } from '../wallet/wallet.module.js';
import { CheckoutController } from './checkout.controller.js';
import { CHECKOUT_SETUP, CheckoutService, checkoutSetupFromEnv } from './checkout.service.js';

// Hosted mobile-money checkout. CHECKOUT_PRIMARY picks the gateway: PaySuite
// (M-Pesa and e-Mola) in production, PawaPay kept as an option (PAY-12). See
// checkout.config.ts for the environment variables.
@Module({
  imports: [WalletModule],
  controllers: [CheckoutController],
  providers: [{ provide: CHECKOUT_SETUP, useFactory: checkoutSetupFromEnv }, CheckoutService],
  exports: [CheckoutService],
})
export class CheckoutModule {}
