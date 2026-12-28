import { searchFromHref } from './saved-search';

// Links that open the app from outside.
//
// nhonga://pagamento/<id> comes from the page the payment provider returns to
// after a top-up made in the app. The wallet screen that started the payment
// is already waiting for it and checks how it ended, so the link only needs
// to bring the person back to their account, not to a page of its own.
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  if (/(^|\/)pagamento(\/|$)/.test(path)) return '/conta';
  // nhonga://auth?code=… ends a Google/Facebook sign-in (AUTH-13). The
  // account screen that opened the browser reads the code itself.
  if (/^(nhonga:\/\/|\/)auth(\/|\?|$)/.test(path)) return '/conta';
  return path;
}

/**
 * The screen a tapped notification opens (AUD-71). Notices carry an address of
 * the website; the app has only some of those pages, so the rest open the
 * nearest one it does have. Anything that is not a Nhonga path is ignored.
 */
export function noticePath(href: unknown): string | null {
  if (typeof href !== 'string' || !/^\/(?![/\\])/.test(href)) return null;
  const path = href.split(/[?#]/)[0] ?? '/';
  if (/^\/(produto|loja|mensagens|compras)\/[^/]+$/.test(path)) return path;
  if (path === '/mensagens' || path === '/compras') return path;
  if (path.startsWith('/vender/planos')) return '/planos';
  // A saved search: the app's home shows a category or a text.
  const { q, category } = searchFromHref(href.split('#')[0] ?? '');
  const query = [
    category ? `category=${encodeURIComponent(category)}` : '',
    q ? `q=${encodeURIComponent(q)}` : '',
  ].filter(Boolean);
  if (query.length > 0) return `/?${query.join('&')}`;
  return '/conta';
}
