/** How many proxies in front of the API are ours (1 to 3; anything else is 1). */
export function trustedHops(env: Record<string, string | undefined>): number {
  const n = Number(env['TRUST_PROXY_HOPS']);
  return Number.isInteger(n) && n >= 1 && n <= 3 ? n : 1;
}
