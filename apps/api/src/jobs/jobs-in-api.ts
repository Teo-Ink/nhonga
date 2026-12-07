/**
 * Whether this process runs the scheduled jobs on its own timers (ARC-02).
 *
 * They used to live only inside the API: every API task ran every job, so two
 * tasks did the work twice and a deploy restarted the clocks. The jobs now have
 * their own entrypoint (`node dist/jobs.js`), started on a schedule as a single
 * task. An environment turns the in-API timers off with JOBS_IN_API=false once
 * its schedule is seen running; until then both run, which is safe because each
 * job claims its work in the database.
 */
export function jobsInApi(raw = process.env['JOBS_IN_API']): boolean {
  const v = (raw ?? '').trim().toLowerCase();
  return !(v === 'false' || v === '0' || v === 'off' || v === 'no');
}
