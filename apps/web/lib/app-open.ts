// SITE-03: links to the site open the app, on phones that have it.
//
// Android and iOS only hand a web address to an app when the site itself says,
// in two files under /.well-known/, that the app is its own. What goes in them
// is public by design: anyone can read it at the address.

export const ANDROID_PACKAGE = 'mz.co.nhonga.app';
export const IOS_BUNDLE = 'mz.co.nhonga.app';

/**
 * SHA-256 of the certificates that sign the Android app: the Play "app signing
 * key" (Play Console > Test and release > App integrity) and, for test builds
 * installed outside Play, the Expo upload key. Until one is listed here the
 * file is not served and links keep opening the browser.
 */
export const ANDROID_CERT_SHA256: readonly string[] = [];

/** Apple's team id, known once the developer account exists. */
export const APPLE_TEAM_ID = '';

/** The pages the app has a screen for. Keep in step with app.json. */
export const APP_PATHS = ['/produto/*', '/loja/*'] as const;

const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

export function assetLinks(fingerprints: readonly string[] = ANDROID_CERT_SHA256): object[] | null {
  const valid = fingerprints.map((f) => f.trim().toUpperCase()).filter((f) => FINGERPRINT.test(f));
  if (valid.length === 0) return null;
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: ANDROID_PACKAGE,
        sha256_cert_fingerprints: valid,
      },
    },
  ];
}

export function appleAppSiteAssociation(teamId: string = APPLE_TEAM_ID): object | null {
  if (!/^[A-Z0-9]{10}$/.test(teamId)) return null;
  return {
    applinks: {
      details: [
        {
          appIDs: [`${teamId}.${IOS_BUNDLE}`],
          components: APP_PATHS.map((path) => ({ '/': path })),
        },
      ],
    },
  };
}
