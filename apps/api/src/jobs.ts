import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { resolveAppVersion } from './common/app-version.js';
import { initErrorReporting } from './common/error-reporter.js';
import { JsonLogger } from './common/json-logger.js';
import type { AppConfig } from './config/config.schema.js';
import { parseJobs, runJobs } from './jobs/runner.js';
import { AlertsService } from './modules/alerts/alerts.service.js';
import { ListingExpiry, listingTtlDays } from './modules/catalog/listing-expiry.js';
import { CheckoutService } from './modules/checkout/checkout.service.js';
import { PurchasesService } from './modules/purchases/purchases.service.js';
import { RetentionService, retentionPolicy } from './modules/retention/retention.service.js';
import { ProReminders } from './modules/wallet/pro-reminders.js';

/**
 * The scheduled jobs as their own process (ARC-02):
 *
 *   node dist/jobs.js                    every job, once
 *   node dist/jobs.js checkout-sweep     only the ones named
 *
 * Started on a schedule as one task of the API image, so each job runs once
 * however many API tasks are serving. It builds the same services as the API
 * (same configuration, same database) without the HTTP server, runs the jobs,
 * and exits: 0 when every job ran, 1 when any failed.
 */
async function main(): Promise<number> {
  // This process must not also start the API's own timers.
  process.env['JOBS_IN_API'] = 'false';
  const jobs = parseJobs(process.argv.slice(2));

  process.env['APP_VERSION'] = await resolveAppVersion();
  await initErrorReporting();
  const json = (process.env['NODE_ENV'] ?? 'development') !== 'development';
  const app = await NestFactory.createApplicationContext(AppModule, {
    ...(json ? { logger: new JsonLogger() } : {}),
  });
  const log = new Logger('Jobs');
  try {
    const config = app.get(ConfigService<AppConfig, true>);
    const retention = retentionPolicy();
    const results = await runJobs(
      jobs,
      {
        checkout: app.get(CheckoutService, { strict: false }),
        purchases: app.get(PurchasesService, { strict: false }),
        expiry: app.get(ListingExpiry, { strict: false }),
        reminders: app.get(ProReminders, { strict: false }),
        alerts: app.get(AlertsService, { strict: false }),
        listingTtlDays: listingTtlDays(),
        alertsEnabled: (config.get('alertsSweepMinutes', { infer: true }) ?? 0) > 0,
        retention: app.get(RetentionService, { strict: false }),
        retentionEnabled: retention.otpDays + retention.sessionDays + retention.messageDays > 0,
      },
      { info: (line) => log.log(line), error: (line) => log.error(line) },
    );
    return results.every((r) => r.ok) ? 0 : 1;
  } finally {
    await app.close();
  }
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    // Configuration or database trouble before any job could start.
    console.error(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: 'ERROR',
        context: 'Jobs',
        msg: `job_failed job=startup error=${e instanceof Error ? e.message : String(e)}`,
      }),
    );
    process.exit(1);
  },
);
