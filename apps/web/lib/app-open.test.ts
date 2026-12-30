import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_PATHS, appleAppSiteAssociation, assetLinks } from './app-open';

const print = Array.from({ length: 32 }, (_, i) => (i + 16).toString(16).toUpperCase()).join(':');

describe('links to the site that open the app (SITE-03)', () => {
  it('serves nothing until a signing certificate is listed', () => {
    expect(assetLinks([])).toBeNull();
    expect(assetLinks(['not a fingerprint'])).toBeNull();
    expect(appleAppSiteAssociation('')).toBeNull();
  });

  it('names the app and its certificates for Android', () => {
    expect(assetLinks([print.toLowerCase(), 'junk'])).toEqual([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'mz.co.nhonga.app',
          sha256_cert_fingerprints: [print],
        },
      },
    ]);
  });

  it('names the app and the pages for iOS', () => {
    expect(appleAppSiteAssociation('ABCDE12345')).toEqual({
      applinks: {
        details: [
          {
            appIDs: ['ABCDE12345.mz.co.nhonga.app'],
            components: [{ '/': '/produto/*' }, { '/': '/loja/*' }],
          },
        ],
      },
    });
  });

  it('the app claims the same pages as the site offers', () => {
    const app = JSON.parse(readFileSync(join(__dirname, '../../mobile/app.json'), 'utf8')) as {
      expo: { android: { intentFilters: { data: { pathPrefix: string }[] }[] } };
    };
    const claimed = new Set(
      app.expo.android.intentFilters.flatMap((f) => f.data.map((d) => d.pathPrefix)),
    );
    expect([...claimed].sort()).toEqual(APP_PATHS.map((p) => p.replace('*', '')).sort());
  });
});
