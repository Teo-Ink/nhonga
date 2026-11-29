import { IS_DEMO } from '../lib/demo';
import { ProductCard } from '../components/ProductCard';
import { AdSlot } from '../components/AdSlot';
import { PostAdBanner } from '../components/home/PostAdBanner';
import { AppPromo } from '../components/home/AppPromo';
import { HomeHeroSearch } from '../components/home/HomeHeroSearch';
import { HomeCats } from '../components/home/HomeCats';
import { ChangePlace } from '../components/home/ChangePlace';
import { cookies } from 'next/headers';
import { PopularCategories } from '../components/home/PopularCategories';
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
  searchProducts,
  type District,
  type HomeStats,
  type ProductListItem,
  type Province,
} from '../lib/api';
import { getDictionary } from '../lib/i18n/index';

export const dynamic = 'force-dynamic';

// Feed-first home (UX-15 task 2): header search, a row of categories, then the
// newest listings for the place chosen in the header. The hero (desktop only)
// and the photo category cards (desktop only) are decoration around that.
const FEED_FIRST = 8;
const FEED_SIZE = 20;

export default async function HomePage() {
  const { t } = await getDictionary();

  // The place remembered by the header's location chip ("province|district").
  const [province = '', district = ''] = decodeURIComponent(
    (await cookies()).get('nh_loc')?.value ?? '',
  ).split('|');

  let products: ProductListItem[] = [];
  let failed = false;
  try {
    products = province
      ? (
          await searchProducts({
            province,
            ...(district ? { district } : {}),
            sort: 'newest',
          })
        ).items
      : await listProducts();
  } catch {
    failed = true;
  }

  let stats: HomeStats | null = null;
  try {
    stats = await getHomeStats();
  } catch {
    stats = null;
  }

  let provinces: Province[] = [];
  let districts: District[] = [];
  try {
    [provinces, districts] = await Promise.all([getProvinces(), getDistricts()]);
  } catch {
    provinces = [];
    districts = [];
  }

  const recent = [...products]
    .sort((a, b) => {
      const ta = a.postedAt ? Date.parse(a.postedAt) : 0;
      const tb = b.postedAt ? Date.parse(b.postedAt) : 0;
      return tb - ta;
    })
    .slice(0, FEED_SIZE);
  const placeName = provinces.find((pr) => pr.code === province)?.name ?? t.home.feed_everywhere;
  const moreHref = `/pesquisa?sort=newest${province ? `&province=${encodeURIComponent(province)}` : ''}`;

  return (
    <>
      <HomeHeroSearch t={t} provinces={provinces} districts={districts} />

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
        <h1 className="homeh1">{t.home.search_title}</h1>
        <HomeCats t={t} />

        <PopularCategories t={t} />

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
              <EmptyState icon={<IconBox />}>{t.home.feed_empty}</EmptyState>
            ) : (
              <>
                <div className="grid grid--listings">
                  {recent.slice(0, FEED_FIRST).map((p) => (
                    <ProductCard key={p.id} p={p} t={t} />
                  ))}
                </div>
                {/* Second position, inside the feed after the first eight cards.
                    A different placement, so one campaign is not shown twice. */}
                <div className="homefeed__ad">
                  <AdSlot t={t} placement="inline" />
                </div>
                {recent.length > FEED_FIRST ? (
                  <div className="grid grid--listings">
                    {recent.slice(FEED_FIRST).map((p) => (
                      <ProductCard key={p.id} p={p} t={t} />
                    ))}
                  </div>
                ) : null}
                <a className="btn btn--ghost homefeed__more" href={moreHref}>
                  {t.home.feed_more}
                </a>
              </>
            )}
          </section>
        )}

        <PostAdBanner t={t} />

        <RecentlyViewed title={t.home.recent_viewed} />

        {stats ? <StatStrip stats={stats} t={t.home} /> : null}

        <HowItWorks t={t} />

        <BuySell t={t} />

        <HomeFaq t={t} />

        <AppPromo t={t} />

        <TrustStrip t={t} />
      </div>

      {IS_DEMO ? (
        <p className="notice" role="note">
          {t.home.demo_notice}
        </p>
      ) : null}
    </>
  );
}
