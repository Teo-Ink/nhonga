import { describe, expect, it } from 'vitest';
import { directImage } from './image-direct';
import { imageHostsFromEnv } from './security-headers.mjs';

describe('demo photos from Wikimedia', () => {
  it('are fetched by the browser, and nothing else is', () => {
    expect(directImage('https://upload.wikimedia.org/wikipedia/commons/a/a2/X.jpg')).toBe(true);
    expect(
      directImage('https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a2/X.jpg/1280px-X.jpg'),
    ).toBe(true);
    expect(directImage('https://live.staticflickr.com/1/2_b.jpg')).toBe(false);
    expect(directImage('https://upload.wikimedia.org.evil.example/x.jpg')).toBe(false);
    expect(directImage('/ph?t=x')).toBe(false);
  });

  it('their hosts are allowed on the demo site only', () => {
    expect(imageHostsFromEnv({ NEXT_PUBLIC_DEMO_MODE: '1', NODE_ENV: 'production' })).toEqual([
      'live.staticflickr.com',
      'upload.wikimedia.org',
      'thumb.wikimedia.org',
    ]);
    expect(imageHostsFromEnv({ NODE_ENV: 'production', IMAGE_HOSTS: 'cdn.nhonga.co.mz' })).toEqual([
      'cdn.nhonga.co.mz',
    ]);
  });
});
