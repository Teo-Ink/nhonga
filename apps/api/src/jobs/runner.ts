/**
 * The scheduled jobs, run once each and reported (ARC-02).
 *
 * Kept free of Nest so it can be tested by hand: `jobs.ts` builds the real
 * services and passes them in.
 */

export const JOB_NAMES = [
  'checkout-sweep',
  'listing-expiry',
  'pro-reminders',
  'alerts',
  'retention',
] as const;
export type JobName = (typeof JOB_NAMES)[number];

export interface JobDeps {
  /** Asks the gateway about pending payments; returns how many it looked at. */
  checkout: { sweepPending(): Promise<number> };
  /** Compra Protegida deadlines (BUY-01); 0 while it is off. */
  purchases: { sweep(): Promise<number> };
  expiry: { expire(days: number): Promise<number> };
  reminders: { sweep(): Promise<{ ending: number; ended: number }> };
  alerts: { runScheduled(): Promise<{ searches: number; alerted: number }> };
  retention: { purge(): Promise<{ otp: number; sessions: number; conversations: number }> };
  /** False when every retention period is 0 (nothing is ever purged). */
  retentionEnabled: boolean;
  /** 0 turns listing expiry off (LISTING_TTL_DAYS). */
  listingTtlDays: number;
  /** False turns the alert pass off (ALERTS_SWEEP_MINUTES=0). */
  alertsEnabled: boolean;
}

export interface JobResult {
  job: JobName;
  ok: boolean;
  /** The job is switched off in this environment. */
  skipped: boolean;
  ms: number;
  detail: Record<string, number>;
  error?: string;
}

export interface JobLog {
  info(line: string): void;
  error(line: string): void;
}

/** The jobs named on the command line; none named means all of them. */
export function parseJobs(args: readonly string[]): JobName[] {
  const names = args.filter((a) => !a.startsWith('-'));
  const unknown = names.filter((n) => !(JOB_NAMES as readonly string[]).includes(n));
  if (unknown.length > 0) {
    throw new Error(`Unknown job: ${unknown.join(', ')}. Jobs: ${JOB_NAMES.join(', ')}.`);
  }
  return names.length > 0 ? [...new Set(names as JobName[])] : [...JOB_NAMES];
}

async function runOne(job: JobName, deps: JobDeps): Promise<Record<string, number> | null> {
  switch (job) {
    case 'checkout-sweep':
      return {
        checked: await deps.checkout.sweepPending(),
        purchases: await deps.purchases.sweep(),
      };
    case 'listing-expiry':
      if (deps.listingTtlDays <= 0) return null;
      return { archived: await deps.expiry.expire(deps.listingTtlDays) };
    case 'pro-reminders':
      return { ...(await deps.reminders.sweep()) };
    case 'alerts':
      if (!deps.alertsEnabled) return null;
      return { ...(await deps.alerts.runScheduled()) };
    case 'retention':
      if (!deps.retentionEnabled) return null;
      return { ...(await deps.retention.purge()) };
  }
}

/**
 * Runs each job once, in order. One job failing does not stop the others: a
 * gateway outage must not keep reminders from going out. Every job leaves one
 * line (`job_done …` or `job_failed …`), and the run ends with `jobs_done`,
 * which the "jobs stopped running" alarm watches for.
 */
export async function runJobs(
  jobs: readonly JobName[],
  deps: JobDeps,
  log: JobLog,
  now: () => number = Date.now,
): Promise<JobResult[]> {
  const results: JobResult[] = [];
  for (const job of jobs) {
    const start = now();
    try {
      const detail = await runOne(job, deps);
      const ms = now() - start;
      const r: JobResult = { job, ok: true, skipped: detail === null, ms, detail: detail ?? {} };
      results.push(r);
      const facts = Object.entries(r.detail)
        .map(([k, v]) => ` ${k}=${v}`)
        .join('');
      log.info(r.skipped ? `job_skipped job=${job}` : `job_done job=${job} ms=${ms}${facts}`);
    } catch (e) {
      const ms = now() - start;
      const error = e instanceof Error ? e.message : String(e);
      results.push({ job, ok: false, skipped: false, ms, detail: {}, error });
      log.error(`job_failed job=${job} ms=${ms} error=${error}`);
    }
  }
  const failed = results.filter((r) => !r.ok).length;
  log.info(`jobs_done ran=${results.length - failed} failed=${failed}`);
  return results;
}
