import type { Metadata } from 'next';
import { IS_DEMO } from '../lib/demo';
import { ProductCard } from '../components/ProductCard';
import { AdSlot } from '../components/AdSlot';
import { PostAdBanner } from '../components/home/PostAdBanner';
import { AppPromo } from '../components/home/AppPromo';
import { SourcingHero } from '../components/home/SourcingHero';
import { HomeDeck, type DeckPick } from '../components/home/HomeDeck';
import { HomeCats } from '../components/home/HomeCats';
import { ChangePlace } from '../components/home/ChangePlace';
import { Suspense } from 'react';
import { cookies } from 'next/headers';
import { RecentlyViewed } from '../components/RecentlyViewed';
import { HowItWorks } from '../components/home/HowItWorks';
import { BuySell } from '../components/home/BuySell';
import { HomeFaq } from '../components/home/HomeFaq';
import { StatStrip } from '../components/home/StatStrip';
import { EmptyState, TrustStrip } from '../components/ui';
import { IconBox } from '../components/icons';
import {
  getDistricts,
  getHomeStats,
  getProvinces,
  listProducts,
  getAd,
  searchProducts,
  getCategoryCover,
  type District,
  type HomeStats,
  type ProductListItem,
  type Province,
} from '../lib/api';
import { fill, getDictionary } from '../lib/i18n/index';
import { WelcomeStrip } from '../components/home/WelcomeStrip';
import { organizationLd } from '../lib/seo';
import { siteOrigin } from '../lib/site';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { alternates: { canonical: '/' } };

// Feed-first home (UX-15 task 2): header search, a row of categories, then the
// newest listings for the place chosen in the header. The hero (desktop only)
// and the photo category cards (desktop only) are decoration around that.
// The grid is 2, 3, 4 or 6 cards wide; 12 and 24 fill whole rows at each.
const FEED_FIRST = 12;
const FEED_SIZE = 24;

export default async function HomePage() {
  const { t } = await getDictionary();

  // The place remembered by the header's location chip ("province|district").
  const jar = await cookies();
  const [province = '', district = ''] = decodeURIComponent(jar.get('nh_loc')?.value ?? '').split(
    '|',
  );
  const firstVisit = !jar.has('nh_hi');

  // Everything the page needs is asked for at once; each part fails on its
  // own, so one slow or broken answer does not blank the rest.
  const feed = province
    ? searchProducts({ province, ...(district ? { district } : {}), sort: 'newest' }).then(
        (r) => r.items,
      )
    : listProducts();
  const [feedR, statsR, placesR, picks, homeAd] = await Promise.all([
    feed.then(
      (items) => ({ ok: true as const, items }),
      () => ({ ok: false as const, items: [] as ProductListItem[] }),
    ),
    getHomeStats().catch(() => null),
    Promise.all([getProvinces(), getDistricts()]).catch(() => [[], []] as [Province[], District[]]),
    // DESIGN-03: three "most searched" picks, each with the newest photo of its
    // category (a generated placeholder when the category has none yet).
    Promise.all(
      (['telemoveis', 'beleza', 'moda'] as const).map(async (slug): Promise<DeckPick> => {
        const cover = await getCategoryCover(slug).catch(() => null);
        return {
          slug,
          image: cover ?? `/ph?c=${slug}&t=${encodeURIComponent(t.categories[slug])}`,
        };
      }),
    ),
    getAd('homecard'),
  ]);
  const products = feedR.items;
  const failed = !feedR.ok;
  const stats: HomeStats | null = statsR;
  const [provinces, districts] = placesR;

  const recent = [...products]
    .sort((a, b) => {
      const ta = a.postedAt ? Date.parse(a.postedAt) : 0;
      const tb = b.postedAt ? Date.parse(b.postedAt) : 0;
      return tb - ta;
    })
    .slice(0, FEED_SIZE);
  const placeName = provinces.find((pr) => pr.code === province)?.name ?? t.home.feed_everywhere;
  const moreHref = `/pesquisa?sort=newest${province ? `&province=${encodeURIComponent(province)}` : ''}`;

  const siteLd = organizationLd(await siteOrigin());

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: siteLd }} />
      {firstVisit ? <WelcomeStrip text={t.home.welcome} close={t.home.welcome_close} /> : null}
      <SourcingHero t={t} provinces={provinces} districts={districts} />
      <HomeDeck t={t} picks={picks} ad={homeAd} where="top" />

      {/* The premium advertising position (ADS-01): right under the
          hero and its search on desktop; on phones, where there is no hero, it is
          the first thing under the header. A booked campaign shows
          here; when none is live it invites businesses to advertise. */}
      <div className="homebillboard">
        <AdSlot t={t} placement="leaderboard" />
      </div>

      {/* Everything under the hero is a stack of full-width "sheets" with
          centred headings (UX-13). The header and the hero are unchanged. */}
      <div className="homeflow">
        <HomeCats t={t} />

        {failed ? (
          <section className="section">
            <EmptyState icon={<IconBox />}>{t.home.load_error}</EmptyState>
          </section>
        ) : (
          <section className="section homefeed" aria-labelledby="recent">
            <div className="homefeed__head">
              <h2 className="homefeed__title" id="recent">
                {t.home.feed_title.replace('{place}', placeName)}
              </h2>
              <ChangePlace label={t.home.feed_change} />
            </div>
            {recent.length === 0 ? (
              <>
                <EmptyState icon={<IconBox />}>
                  {province ? fill(t.home.feed_starting, { place: placeName }) : t.home.feed_empty}
                </EmptyState>
                {province ? (
                  <a className="btn btn--ghost homefeed__more" href="/pesquisa?sort=newest">
                    {t.home.feed_all_country}
                  </a>
                ) : null}
              </>
            ) : (
              <>
                <div className="grid grid--listings">
                  {recent.slice(0, FEED_FIRST).map((p) => (
                    <ProductCard key={p.id} p={p} t={t} />
                  ))}
                </div>
                {/* Second position, inside the feed after the first twelve cards.
                    A different placement, so one campaign is not shown twice. */}
                <div className="homefeed__ad">
                  <AdSlot t={t} placement="inline" />
                </div>
                {recent.length > FEED_FIRST ? (
                  <Suspense>
                    <div className="grid grid--listings">
                      {recent.slice(FEED_FIRST).map((p) => (
                        <ProductCard key={p.id} p={p} t={t} />
                      ))}
                    </div>
                  </Suspense>
                ) : null}
                <a className="btn btn--ghost homefeed__more" href={moreHref}>
                  {t.home.feed_more}
                </a>
              </>
            )}
          </section>
        )}

        {/* Its own boundary: the browser wakes this part up after the first
            screen already answers taps (PERF-05). */}
        <Suspense>
          <HomeDeck t={t} picks={picks} ad={homeAd} where="feed" />

          <PostAdBanner t={t} />

          <RecentlyViewed title={t.home.recent_viewed} />

          {stats ? <StatStrip stats={stats} t={t.home} /> : null}

          <HowItWorks t={t} />

          <BuySell t={t} />

          <HomeFaq t={t} />

          <AppPromo t={t} />

          <TrustStrip t={t} />
        </Suspense>
      </div>

      {IS_DEMO ? (
        <p className="notice" role="note">
          {t.home.demo_notice}
        </p>
      ) : null}
    </>
  );
}
