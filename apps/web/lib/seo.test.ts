import { describe, expect, it } from 'vitest';
import { MAX_PAGE, pageNumber } from './api';
import { categorySeo, isCategorySlug, itemCondition, jsonLd, securityTxt, shopLd } from './seo';
import { CATEGORY_SLUGS } from './site';
import { wwwRedirect } from './www-redirect';

describe('SEO-01', () => {
  it('gives every category its own title and a description that fits', () => {
    const all = CATEGORY_SLUGS.map((s) => categorySeo(s));
    expect(new Set(all.map((c) => c.title)).size).toBe(CATEGORY_SLUGS.length);
    for (const c of all) {
      expect(`${c.title} | Nhonga`.length).toBeLessThanOrEqual(62);
      expect(c.description.length).toBeLessThanOrEqual(160);
    }
    expect(isCategorySlug('empregos')).toBe(false);
  });

  it('accepts only pages that can exist', () => {
    expect(pageNumber(undefined)).toBe(1);
    expect(pageNumber('3')).toBe(3);
    for (const bad of ['0', '-1', '1.5', 'x', '01', String(MAX_PAGE + 1)])
      expect(pageNumber(bad)).toBeNull();
  });

  it('states a condition only when the seller did', () => {
    expect(itemCondition({ Estado: 'Usado' })).toContain('UsedCondition');
    expect(itemCondition({ Estado: 'Novo' })).toContain('NewCondition');
    expect(itemCondition({})).toBeUndefined();
  });

  it('cannot be closed by a listing title', () => {
    expect(jsonLd({ name: '</script><b>' })).not.toContain('<');
  });

  it('sends www to the main address and nothing else', () => {
    const site = 'https://nhonga.co.mz';
    expect(wwwRedirect('www.nhonga.co.mz', site, '/ajuda?a=1')).toBe(`${site}/ajuda?a=1`);
    expect(wwwRedirect('nhonga.co.mz', site, '/')).toBeNull();
    expect(wwwRedirect('www.outro.test', site, '/')).toBeNull();
    expect(wwwRedirect('www.nhonga.co.mz', undefined, '/')).toBeNull();
  });
});

describe('security.txt and shop data (SEC-28, SITE-05)', () => {
  it('names a contact and an expiry in the future, within a year', () => {
    const now = new Date('2027-01-10T15:00:00Z');
    const txt = securityTxt('https://nhonga.co.mz', 'a@b.mz', now);
    expect(txt).toContain('Contact: mailto:a@b.mz');
    expect(txt).toContain('Canonical: https://nhonga.co.mz/.well-known/security.txt');
    const expires = new Date(/Expires: (.+)/.exec(txt)![1]!);
    expect(expires.getTime()).toBeGreaterThan(now.getTime());
    expect(expires.getTime() - now.getTime()).toBeLessThan(366 * 86_400_000);
  });

  it('describes a shop without claiming a rating, and cannot break out of the script tag', () => {
    const ld = shopLd('https://nhonga.co.mz', { slug: 'loja-a', name: '</script><b>Loja' });
    expect(ld).not.toContain('</script>');
    const data = JSON.parse(ld) as { '@graph': Array<Record<string, unknown>> };
    expect(data['@graph'][1]).toEqual({
      '@type': 'Organization',
      name: '</script><b>Loja',
      url: 'https://nhonga.co.mz/loja/loja-a',
    });
  });
});
