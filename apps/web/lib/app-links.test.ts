import { describe, expect, it } from 'vitest';
import { appLinks } from './app-links';

describe('appLinks (APP-LINKS)', () => {
  it('has no links until the stores are set', () => {
    expect(appLinks({})).toEqual({ android: null, ios: null });
    expect(appLinks({ PLAY_STORE_URL: '  ', APP_STORE_URL: '' })).toEqual({
      android: null,
      ios: null,
    });
  });

  it('takes each store address, and only from that store', () => {
    expect(
      appLinks({
        PLAY_STORE_URL: 'https://play.google.com/store/apps/details?id=mz.co.nhonga.app',
        APP_STORE_URL: 'https://apps.apple.com/app/id123456789',
      }),
    ).toEqual({
      android: 'https://play.google.com/store/apps/details?id=mz.co.nhonga.app',
      ios: 'https://apps.apple.com/app/id123456789',
    });
    expect(
      appLinks({
        PLAY_STORE_URL: 'https://example.com/store/apps/details?id=mz.co.nhonga.app',
        APP_STORE_URL: 'not a url',
      }),
    ).toEqual({ android: null, ios: null });
  });
});
