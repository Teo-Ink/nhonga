// Where to get the mobile apps (APP-LINKS). The addresses come from the
// server's settings, so the sign-in page can say "em breve" before the apps
// are in the stores and link to them afterwards, without a new build:
//   PLAY_STORE_URL=https://play.google.com/store/apps/details?id=mz.co.nhonga.app
//   APP_STORE_URL=https://apps.apple.com/app/id<number>
export interface AppLinks {
  android: string | null;
  ios: string | null;
  /**
   * Staging only (APP_BADGES_PREVIEW=1): show the store badges before the
   * apps are published, as pictures without a link and marked "em breve",
   * so the owner can see the page. Never on the public site: the brands'
   * rules tie a badge to an app that is in the store.
   */
  preview: boolean;
}

function storeUrl(value: string | undefined, origin: string): string | null {
  const v = value?.trim();
  if (!v) return null;
  try {
    const u = new URL(v);
    // Only the store itself: a typo or a pasted tracking link is ignored.
    return u.origin === origin ? u.toString() : null;
  } catch {
    return null;
  }
}

export function appLinks(env: Record<string, string | undefined> = process.env): AppLinks {
  return {
    android: storeUrl(env['PLAY_STORE_URL'], 'https://play.google.com'),
    ios: storeUrl(env['APP_STORE_URL'], 'https://apps.apple.com'),
    // An indexable site is the public one: no preview there, whatever is set.
    preview: env['APP_BADGES_PREVIEW'] === '1' && env['SITE_INDEXABLE'] !== '1',
  };
}
