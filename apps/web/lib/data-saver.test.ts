import { describe, expect, it } from 'vitest';
import { lighterImageQuery, saverWanted } from './data-saver';

describe('data saver (GROW-04)', () => {
  it('is wanted with the switch on or the browser asking for it', () => {
    expect(saverWanted('1', null)).toBe(true);
    expect(saverWanted(undefined, 'on')).toBe(true);
    expect(saverWanted('0', null)).toBe(false);
    expect(saverWanted(undefined, null)).toBe(false);
  });

  it('makes photos at most 384 px wide and quality 45', () => {
    const q = lighterImageQuery(new URLSearchParams('url=%2Fapi%2Fmedia%2Fabc&w=1080&q=75'))!;
    expect(q.get('w')).toBe('384');
    expect(q.get('q')).toBe('45');
    expect(q.get('url')).toBe('/api/media/abc');
  });

  it('keeps small photos small and leaves light ones alone', () => {
    expect(lighterImageQuery(new URLSearchParams('url=%2Fph&w=256&q=75'))!.get('w')).toBe('256');
    expect(lighterImageQuery(new URLSearchParams('url=%2Fph&w=256&q=40'))).toBeNull();
    expect(lighterImageQuery(new URLSearchParams('w=640&q=75'))).toBeNull();
  });
});
