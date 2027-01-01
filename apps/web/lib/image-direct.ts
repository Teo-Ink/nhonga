/**
 * Photos the browser fetches straight from their host instead of through our
 * image optimiser. Wikimedia asks automated clients to identify themselves and
 * may refuse the optimiser's anonymous request; a visitor's browser is always
 * served. Only the demo catalogue uses these hosts.
 */
export function directImage(src: string): boolean {
  return /^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(src);
}
