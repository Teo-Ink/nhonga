/**
 * One address per page (SEO-01): www.nhonga.co.mz answers with a permanent
 * redirect to the address in SITE_URL. Null when there is nothing to do. The
 * target always comes from our own setting, never from the request's host.
 */
export function wwwRedirect(
  host: string | null,
  siteUrl: string | undefined,
  pathAndQuery: string,
): string | null {
  if (!host || !siteUrl) return null;
  const site = new URL(siteUrl);
  if (host.toLowerCase() !== `www.${site.host}`) return null;
  return `${site.origin}${pathAndQuery}`;
}
