/**
 * Access tokens for Google APIs, from the metadata server that every Cloud Run
 * instance has. No key file exists anywhere: the service's own identity is
 * used, and what it may do is set in Terraform.
 */
const METADATA =
  'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';

export type Fetch = typeof fetch;
export type TokenSource = () => Promise<string>;

export function googleTokenSource(
  fetcher: Fetch = fetch,
  now: () => number = Date.now,
): TokenSource {
  let token: string | null = null;
  let until = 0;
  return async () => {
    // Renewed a minute early, so a request never carries one about to lapse.
    if (token && now() < until - 60_000) return token;
    const res = await fetcher(METADATA, { headers: { 'Metadata-Flavor': 'Google' } });
    if (!res.ok) throw new Error(`google token: HTTP ${res.status}`);
    const body = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!body.access_token) throw new Error('google token: empty');
    token = body.access_token;
    until = now() + (body.expires_in ?? 300) * 1000;
    return token;
  };
}
