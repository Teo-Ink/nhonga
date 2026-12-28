import { describe, expect, it } from 'vitest';
import { jobsInApi } from './jobs-in-api.js';
import { type JobDeps, JOB_NAMES, parseJobs, runJobs } from './runner.js';

function deps(over: Partial<JobDeps> = {}): JobDeps & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    checkout: { sweepPending: async () => (calls.push('checkout'), 3) },
    purchases: { sweep: async () => 0 },
    expiry: { expire: async (d) => (calls.push(`expiry:${d}`), 2) },
    reminders: { sweep: async () => (calls.push('reminders'), { ending: 1, ended: 0 }) },
    alerts: { runScheduled: async () => (calls.push('alerts'), { searches: 4, alerted: 1 }) },
    retention: {
      purge: async () => (calls.push('retention'), { otp: 7, sessions: 2, conversations: 0 }),
    },
    retentionEnabled: true,
    listingTtlDays: 90,
    alertsEnabled: true,
    ...over,
  };
}

function log(): { lines: string[]; info(l: string): void; error(l: string): void } {
  const lines: string[] = [];
  return { lines, info: (l) => lines.push(l), error: (l) => lines.push(`ERROR ${l}`) };
}

describe('scheduled jobs runner (ARC-02)', () => {
  it('runs every job once, in order, and reports each', async () => {
    const d = deps();
    const l = log();
    let t = 0;
    const results = await runJobs(JOB_NAMES, d, l, () => (t += 5));
    expect(d.calls).toEqual(['checkout', 'expiry:90', 'reminders', 'alerts', 'retention']);
    expect(results.map((r) => [r.job, r.ok, r.detail])).toEqual([
      ['checkout-sweep', true, { checked: 3, purchases: 0 }],
      ['listing-expiry', true, { archived: 2 }],
      ['pro-reminders', true, { ending: 1, ended: 0 }],
      ['alerts', true, { searches: 4, alerted: 1 }],
      ['retention', true, { otp: 7, sessions: 2, conversations: 0 }],
    ]);
    expect(l.lines).toEqual([
      'job_done job=checkout-sweep ms=5 checked=3 purchases=0',
      'job_done job=listing-expiry ms=5 archived=2',
      'job_done job=pro-reminders ms=5 ending=1 ended=0',
      'job_done job=alerts ms=5 searches=4 alerted=1',
      'job_done job=retention ms=5 otp=7 sessions=2 conversations=0',
      'jobs_done ran=5 failed=0',
    ]);
  });

  it('one job failing does not stop the others, and is reported as an error', async () => {
    const d = deps({
      checkout: {
        sweepPending: async () => {
          throw new Error('gateway down');
        },
      },
    });
    const l = log();
    const results = await runJobs(['checkout-sweep', 'pro-reminders'], d, l, () => 0);
    expect(results.map((r) => r.ok)).toEqual([false, true]);
    expect(results[0]?.error).toBe('gateway down');
    expect(d.calls).toEqual(['reminders']);
    expect(l.lines[0]).toBe('ERROR job_failed job=checkout-sweep ms=0 error=gateway down');
    expect(l.lines.at(-1)).toBe('jobs_done ran=1 failed=1');
  });

  it('skips the jobs an environment has switched off', async () => {
    const d = deps({ listingTtlDays: 0, alertsEnabled: false, retentionEnabled: false });
    const l = log();
    const results = await runJobs(['listing-expiry', 'alerts', 'retention'], d, l, () => 0);
    expect(d.calls).toEqual([]);
    expect(results.every((r) => r.ok && r.skipped)).toBe(true);
    expect(l.lines).toEqual([
      'job_skipped job=listing-expiry',
      'job_skipped job=alerts',
      'job_skipped job=retention',
      'jobs_done ran=3 failed=0',
    ]);
  });

  it('takes job names from the command line; none means all', () => {
    expect(parseJobs([])).toEqual([...JOB_NAMES]);
    expect(parseJobs(['checkout-sweep', 'checkout-sweep'])).toEqual(['checkout-sweep']);
    expect(parseJobs(['alerts', 'pro-reminders'])).toEqual(['alerts', 'pro-reminders']);
    expect(() => parseJobs(['drop-tables'])).toThrow(/Unknown job: drop-tables/);
  });
});

describe('jobsInApi', () => {
  it('is on unless an environment turns it off', () => {
    expect(jobsInApi(undefined)).toBe(true);
    expect(jobsInApi('')).toBe(true);
    expect(jobsInApi('true')).toBe(true);
    expect(jobsInApi('false')).toBe(false);
    expect(jobsInApi(' FALSE ')).toBe(false);
    expect(jobsInApi('0')).toBe(false);
  });
});
