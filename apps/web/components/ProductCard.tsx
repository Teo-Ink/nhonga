import Image from 'next/image';
import { IconCheck, IconMapPin } from './icons';
import { FavoriteButton } from './FavoriteButton';
import type { ProductListItem } from '../lib/api';
import type { Dictionary } from '../lib/i18n/index';
import { formatListingPrice, priceLabel, formatPrice, keyFacts } from '../lib/format';

// Relative "posted" label from an ISO date, using the dictionary's words.
export function postedLabel(iso: string | null, l: Dictionary['listing']): string {
  if (!iso) return '';
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return l.today;
  if (days === 1) return l.yesterday;
  if (days < 14) return l.days_ago.replace('{n}', String(days));
  if (days < 60) return l.weeks_ago.replace('{n}', String(Math.floor(days / 7)));
  return l.months_ago.replace('{n}', String(Math.floor(days / 30)));
}

// Clean classifieds listing card (Wallapop/OLX-structured, Nhonga's brand): a
// favourite heart over the image, then price, title, up to two key facts and a
// place + age row (UX-15: price is what buyers scan for first).
// The card is a positioned wrapper so the heart button is a sibling of the link
// (never nested inside the anchor).
export function ProductCard({ p, t }: { p: ProductListItem; t: Dictionary }) {
  const posted = postedLabel(p.postedAt, t.listing);
  const facts = keyFacts(p.attributes, p.category?.slug, t.listing.locale, 2);
  return (
    <div className="lcard">
      <a className="lcard__link" href={`/produto/${p.slug}`}>
        <div className="lcard__media">
          {p.featured ? <span className="lcard__featured">{t.listing.featured}</span> : null}
          {p.discountPercent ? <span className="lcard__badge">-{p.discountPercent}%</span> : null}
          {p.bannerUrl ? (
            // A designed banner replaces the plain photo on the card — it already
            // carries the photo, price and a hook, so it stands out in the grid.
            <>
              <img className="fitbg" src={p.bannerUrl} alt="" aria-hidden="true" loading="lazy" />
              <img className="lcard__bannerimg" src={p.bannerUrl} alt={p.title} loading="lazy" />
            </>
          ) : (
            (() => {
              const src = p.image?.url ?? `/ph?t=${encodeURIComponent(p.title)}`;
              const alt = p.image?.alt ?? p.title;
              // Generated /ph placeholders paint as a CSS background (reliable, never
              // unloads); real photos go through next/image for optimisation.
              return src.startsWith('/ph') ? (
                <span
                  className="ph-bg"
                  role="img"
                  aria-label={alt}
                  style={{ backgroundImage: `url("${src.replace(/["\\]/g, encodeURIComponent)}")` }}
                />
              ) : (
                <Image
                  src={src}
                  alt={alt}
                  fill
                  sizes="(max-width: 559px) 50vw, (max-width: 899px) 33vw, (max-width: 1199px) 25vw, 200px"
                  style={{ objectFit: 'cover' }}
                />
              );
            })()
          )}
          {!p.inStock ? <span className="lcard__soldout">{t.common.sold_out}</span> : null}
        </div>
        <div className="lcard__body">
          <span className="lcard__pricerow">
            <span className="lcard__price">
              {priceLabel(
                p.priceCents,
                p.attributes,
                formatListingPrice(p.priceCents, p.category?.slug, t.listing.locale),
              )}
            </span>
            {p.compareAtCents ? (
              <span className="lcard__was">{formatPrice(p.compareAtCents)}</span>
            ) : null}
          </span>
          <span className="lcard__title">{p.title}</span>
          {facts.length > 0 ? <span className="lcard__facts">{facts.join(' · ')}</span> : null}
          <div className="lcard__meta">
            <span className="lcard__loc">
              <IconMapPin width={13} height={13} aria-hidden />
              {p.location ?? p.vendor.displayName}
              {p.vendor.isVerified ? (
                // GROW-02: the verified selo, small, where buyers scan.
                <span className="lcard__verified" title={t.common.verified}>
                  <IconCheck width={11} height={11} aria-hidden />
                  <span className="sr-only">{t.common.verified}</span>
                </span>
              ) : null}
            </span>
            {posted ? <span className="lcard__date">{posted}</span> : null}
          </div>
        </div>
      </a>
      <FavoriteButton id={p.id} label={t.listing.save} />
    </div>
  );
}
