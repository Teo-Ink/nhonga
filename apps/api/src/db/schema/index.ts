/**
 * Schema barrel.
 *
 * Module ownership (architecture §2): each module owns its tables and reaches other modules'
 * data through their service interfaces, never by importing another module's tables directly.
 * The barrel exists for Drizzle Kit and for the migration tooling, not as an invitation to
 * cross-module joins.
 */

export * from './identity.js';
export * from './vendors.js';
export * from './catalog.js';
export * from './commerce.js';
export * from './platform.js';
export * from './promotions.js';
export * from './reviews.js';
export * from './ads.js';
export * from './reports.js';
export * from './complaints.js';
export * from './alerts.js';
export * from './media.js';
export * from './notifications.js';
export * from './messaging.js';
export * from './favorites.js';
export * from './wallet.js';
export * from './checkout.js';
export * from './staff.js';
export * from './deals.js';
export * from './moderation.js';
export * from './purchases.js';
