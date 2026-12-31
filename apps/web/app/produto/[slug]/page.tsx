import { IS_DEMO } from '../../../lib/demo';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { ProductGallery } from '../../../components/ProductGallery';
import { RecordRecentView } from '../../../components/RecentlyViewed';
import { notFound } from 'next/navigation';
import { Rating, VerifiedBadge, ProBadge } from '../../../components/ui';
import {
  IconTruck,
  IconCheck,
  IconShield,
  IconMapPin,
  IconWallet,
  IconStar,
} from '../../../components/icons';
import {
  getCategoryAttributes,
  getPriceCheck,
  getProtectedBuyOn,
  getProduct,
  searchProducts,
  type ProductDetail,
} from '../../../lib/api';
import { getDictionary } from '../../../lib/i18n/index';
import { ProductCard } from '../../../components/ProductCard';
import { ContactSeller } from '../../../components/ContactSeller';
import { OfferBox } from '../../../components/deals/OfferBox';
import { ProtectedBuy } from '../../../components/purchases/ProtectedBuy';
import { ReportListing } from '../../../components/ReportListing';
import { OwnerControls } from '../../../components/vender/OwnerControls';
import { formatAttribute, priceLabel, formatPrice, keyFacts } from '../../../lib/format';
import { postedLabel } from '../../../components/ProductCard';
import { fill } from '../../../lib/i18n/index';
import { breadcrumbLd, itemCondition, jsonLd } from '../../../lib/seo';
import { siteOrigin } from '../../../lib/site';

export const dynamic = 'force-dynamic';

// Open Graph tags so a listing shared on WhatsApp shows a photo, title, price
// and city preview. Runs on the server; the image is the absolute /ph or CDN url.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  try {
    const p = await getProduct(slug);
    const price = formatPrice(p.priceCents);
    const where = p.location ? ` · ${p.location}` : '';
    const title = `${p.title} — ${price}${where}`;
    const description = p.description?.slice(0, 160) || `${p.title} no Nhonga${where}`;
    // A designed banner makes a far better WhatsApp/Facebook card than the raw
    // photo. og:image must be a raster absolute URL, so use the banner's PNG.
    const h = await headers();
    const host = h.get('x-forwarded-host') ?? h.get('host');
    const proto = h.get('x-forwarded-proto') ?? 'http';
    const origin = host ? `${proto}://${host}` : '';
    // Otherwise the Nhonga share picture (GROW-01): photo, price, place and
    // the mark, drawn by the API, so every shared link previews well.
    const rawImage = p.bannerUrl
      ? p.bannerUrl.replace(/\.svg$/i, '.png')
      : `/api/share/${encodeURIComponent(p.slug)}.png`;
    const image =
      rawImage && rawImage.startsWith('/') && origin ? `${origin}${rawImage}` : rawImage;
    return {
      title,
      description,
      alternates: { canonical: `/produto/${encodeURIComponent(p.slug)}` },
      openGraph: {
        title,
        description,
        type: 'website',
        url: `/produto/${encodeURIComponent(p.slug)}`,
        ...(image
          ? { images: [p.bannerUrl ? { url: image } : { url: image, width: 1200, height: 630 }] }
          : {}),
      },
      twitter: { card: image ? 'summary_large_image' : 'summary', title, description },
    };
  } catch {
    return { title: 'Nhonga' };
  }
}

// Structured data (WEB-02, SEO-01): the trail for every listing, and
// Product + Offer for things. A house, a service or an event is not a product.
const NOT_A_PRODUCT = ['imoveis', 'servicos', 'eventos'];
function listingJsonLd(p: ProductDetail, origin: string): string {
  const image = p.images
    .map((i) => i.url)
    .filter(Boolean)
    .map((u) => (u.startsWith('/') ? `${origin}${u}` : u));
  const path = `/produto/${encodeURIComponent(p.slug)}`;
  const condition = itemCondition(p.attributes);
  const trail = breadcrumbLd(origin, [
    { name: 'Nhonga', path: '/' },
    ...(p.category ? [{ name: p.category.name, path: `/categoria/${p.category.slug}` }] : []),
    { name: p.title, path },
  ]);
  const thing = {
    '@type': 'Product',
    name: p.title,
    description: p.description?.slice(0, 500),
    ...(image.length ? { image } : {}),
    category: p.category?.name,
    offers: {
      '@type': 'Offer',
      price: (p.priceCents / 100).toFixed(2),
      priceCurrency: 'MZN',
      availability: p.inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      url: `${origin}${path}`,
      ...(condition ? { itemCondition: condition } : {}),
      ...(p.vendor ? { seller: { '@type': 'Organization', name: p.vendor.displayName } } : {}),
      ...(p.location ? { areaServed: p.location } : {}),
    },
    // The listing's own reviews, never the seller's rating.
    ...(p.ratingCount > 0 && p.ratingAvg !== null
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: p.ratingAvg,
            reviewCount: p.ratingCount,
          },
        }
      : {}),
  };
  const isThing = !NOT_A_PRODUCT.includes(p.category?.slug ?? '') && p.priceCents > 0;
  return jsonLd({ '@context': 'https://schema.org', '@graph': isThing ? [trail, thing] : [trail] });
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { t } = await getDictionary();

  let product: ProductDetail;
  try {
    product = await getProduct(slug);
  } catch (e) {
    if (e instanceof Error && e.message.includes('404')) notFound();
    throw e;
  }

  const photos = product.images.length > 0 ? product.images : product.image ? [product.image] : [];
  // The seller's banner is the gallery's first picture, the same size as the
  // photos (it used to sit above the page at full width, blurry on a computer).
  const galleryImages = product.bannerUrl
    ? [{ url: product.bannerUrl, alt: product.title }, ...photos]
    : photos;

  // Human labels for the attribute keys (marca → "Marca"), from the category's
  // own attribute definitions. Falls back to the raw key if a label is missing.
  const catSlug = product.category?.slug;
  const attrDefs = catSlug ? await getCategoryAttributes(catSlug) : [];
  const labelOf = new Map(attrDefs.map((a) => [a.key, a.label]));
  // "Preço" and "Negociável" are shown with the price, not as specifications.
  const specs = Object.entries(product.attributes).filter(
    ([k]) => k !== 'Preço' && k !== 'Negociável',
  );

  // Other listings in the same category (classifieds "similar" rail).
  // Closest in price first, so a 750.000 MT car suggests other cars around that
  // price rather than a 65.000 MT motorbike.
  const similar = catSlug
    ? (await searchProducts({ category: catSlug })).items
        .filter((p) => p.id !== product.id)
        .sort(
          (a, b) =>
            Math.abs(a.priceCents - product.priceCents) -
            Math.abs(b.priceCents - product.priceCents),
        )
        .slice(0, 6)
    : [];
  const locale = t.listing.locale;
  const priceCheck = catSlug === 'telemoveis' ? await getPriceCheck(slug) : null;
  // The meet-and-check tips are about deals made directly with the seller. Where
  // the buyer can also pay through Nhonga, they are labelled as such.
  const protectedOn = await getProtectedBuyOn(slug);
  const facts = keyFacts(product.attributes, catSlug, locale, 4);
  const posted = postedLabel(product.postedAt, t.listing);
  const priceText = priceLabel(
    product.priceCents,
    product.attributes,
    formatPrice(product.priceCents),
  );
  const negotiable = product.attributes['Negociável'] === 'Sim';

  // Trust tips adapt to the listing's vertical (a property is
  // visited; a service is agreed up front). Falls back to the
  // physical-goods default for the retail categories.
  const TIP_VERTICALS = ['viaturas', 'imoveis', 'servicos', 'eventos'] as const;
  const vertical = (TIP_VERTICALS as readonly string[]).includes(catSlug ?? '')
    ? (catSlug as (typeof TIP_VERTICALS)[number])
    : 'default';
  const tips = t.pdp.tips[vertical];
  const tipIcons: Record<string, (typeof IconShield)[]> = {
    default: [IconTruck, IconCheck, IconShield],
    viaturas: [IconTruck, IconCheck, IconShield],
    imoveis: [IconMapPin, IconCheck, IconShield],
    servicos: [IconCheck, IconWallet, IconStar],
    eventos: [IconCheck, IconShield, IconMapPin],
  };
  const icons = tipIcons[vertical] ?? tipIcons.default!;

  // Category-aware call-to-action: services "request a quote".
  const ctaLabel = catSlug === 'servicos' ? t.contact.cta_quote : undefined;
  const waMessage = catSlug === 'servicos' ? t.contact.wa_quote : undefined;

  return (
    <article className="pdp">
      <script
        type="application/ld+json"
        // JSON-LD for search results (price, availability, seller). Escaped so
        // a listing title can never close the script element.
        dangerouslySetInnerHTML={{ __html: listingJsonLd(product, await siteOrigin()) }}
      />
      <RecordRecentView
        item={{
          slug: product.slug,
          title: product.title,
          image: photos[0]?.url ?? null,
          priceCents: product.priceCents,
        }}
      />
      <nav className="crumbs" aria-label="breadcrumb">
        <span className="crumbs__item">
          <a href="/">{t.common.brand}</a>
          <span className="crumbs__sep" aria-hidden="true">
            /
          </span>
        </span>
        <span className="crumbs__item">
          {/* The path a buyer came down: the category, not the shop. */}
          <a href={catSlug ? `/categoria/${catSlug}` : '/pesquisa'}>
            {product.category?.name ?? t.home.categories}
          </a>
          <span className="crumbs__sep" aria-hidden="true">
            /
          </span>
        </span>
        <span className="crumbs__item">
          <span aria-current="page">{product.title}</span>
        </span>
      </nav>

      {/* OLX-style ad page: gallery + details on the left, a sticky summary
          (title, price, key facts, contact, seller) on the right. On phones the
          grid areas reorder to gallery → summary → details. */}
      <div className="pdp__layout pdpx">
        <div className="pdpx__gallery">
          <ProductGallery images={galleryImages} title={product.title} />
        </div>

        <aside className="pdpx__side">
          <OwnerControls productId={product.id} slug={slug} />
          {/* Price, then title, then place and age (UX-15 task 5). */}
          <div className="pdpx__price">
            <span className="price__now price__now--lg">{priceText}</span>
            {negotiable ? <span className="pdpx__nego">{t.sell.f_negotiable_tag}</span> : null}
            {product.compareAtCents && product.compareAtCents > product.priceCents ? (
              <span className="price__was">{formatPrice(product.compareAtCents)}</span>
            ) : null}
            {product.discountPercent ? (
              <span className="badge badge--deal">-{product.discountPercent}%</span>
            ) : null}
          </div>
          {priceCheck ? (
            <p className={`pricecheck pricecheck--${priceCheck.verdict}`}>
              <strong>{t.pdp[`pc_${priceCheck.verdict}`]}</strong>{' '}
              {priceCheck.verdict === 'very_low' ? `${t.pdp.pc_careful} ` : ''}
              {fill(t.pdp.pc_range, {
                low: formatPrice(priceCheck.lowCents),
                high: formatPrice(priceCheck.highCents),
              })}
            </p>
          ) : null}
          <h1 className="pdp__title">{product.title}</h1>
          <p className="pdpx__meta">
            {product.location ? (
              <span className="pdpx__loc">
                <IconMapPin width={14} height={14} aria-hidden /> {product.location}
              </span>
            ) : null}
            {posted ? (
              <span className="pdpx__posted">
                {fill(t.listing.published, { date: posted.toLowerCase() })}
              </span>
            ) : null}
          </p>

          {facts.length > 0 ? (
            <ul className="factchips" aria-label={t.pdp.specifications}>
              {facts.map((f) => (
                <li key={f} className="factchip">
                  {f}
                </li>
              ))}
            </ul>
          ) : null}

          {product.imeiOnFile ? (
            <p className="imeinote">
              <IconShield width={18} height={18} aria-hidden />
              <span>
                <strong>{t.pdp.imei_badge}</strong> {t.pdp.imei_tip}
              </span>
            </p>
          ) : null}

          <ContactSeller
            slug={product.slug}
            title={product.title}
            priceLabel={priceText}
            contact={product.vendor.contact ?? null}
            t={t.contact}
            ctaLabel={ctaLabel}
            waMessage={waMessage}
            vendorSlug={product.vendor.slug}
            vendorName={product.vendor.displayName}
            safetyNote={
              protectedOn
                ? `${t.contact.safety_direct} ${t.contact.safety_tips[vertical].replace(/^[^:]+:\s*/, '')}`
                : t.contact.safety_tips[vertical]
            }
          />

          <OfferBox slug={product.slug} productId={product.id} priceCents={product.priceCents} />
          <ProtectedBuy slug={product.slug} />

          <a className="seller" href={`/loja/${product.vendor.slug}`}>
            <span className="seller__avatar" aria-hidden>
              {product.vendor.displayName.charAt(0)}
            </span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span className="seller__name">
                {product.vendor.displayName}
                {product.vendor.isVerified ? <VerifiedBadge label={t.common.verified} /> : null}
                {product.vendor.isPro ? <ProBadge label={t.common.pro} /> : null}
                {/* Tenure is a trust signal buyers look for beside the contact
                  button; a seller under a week old is labelled as new (UX-16). */}
                {product.vendor.memberSince ? (
                  <span className="vendorcard__since">
                    {Date.now() - new Date(product.vendor.memberSince).getTime() < 7 * 864e5
                      ? t.seller.new_here
                      : `${t.seller.since} ${new Date(product.vendor.memberSince).getFullYear()}`}
                  </span>
                ) : null}
              </span>
              <span className="seller__meta">
                <Rating value={product.ratingAvg} count={product.ratingCount} />
              </span>
            </span>
            <span className="seller__cta" aria-hidden="true">
              {t.contact.seller_all} →
            </span>
          </a>
        </aside>

        <div className="pdpx__details">
          {product.description ? (
            <section aria-labelledby="pdp-desc">
              <h2 className="pdpx__h2" id="pdp-desc">
                {t.pdp.description}
              </h2>
              <p className="desc">{product.description}</p>
            </section>
          ) : null}

          {specs.length > 0 ? (
            <section aria-labelledby="pdp-specs">
              <h2 className="pdpx__h2" id="pdp-specs">
                {t.pdp.specifications}
              </h2>
              <table className="specs">
                <tbody>
                  {specs.map(([k, v]) => (
                    <tr key={k}>
                      <th scope="row">{labelOf.get(k) ?? k}</th>
                      <td>{formatAttribute(k, v, locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : null}

          {protectedOn ? <h2 className="pdpx__h2">{t.pdp.tips_direct}</h2> : null}
          <ul className="assurances">
            {tips.map((tip, i) => {
              const Icon = icons[i] ?? IconShield;
              return (
                <li className="assurance" key={tip.t}>
                  <Icon width={20} height={20} />
                  <span className="assurance__body">
                    <strong>{tip.t}</strong>
                    <span>{tip.d}</span>
                  </span>
                </li>
              );
            })}
          </ul>

          {IS_DEMO ? (
            <p className="notice" role="note">
              {t.pdp.demo_notice}
            </p>
          ) : null}

          <ReportListing slug={product.slug} t={t.report} />
        </div>
      </div>

      {similar.length > 0 ? (
        <section className="pdpsimilar" aria-label={t.pdp.similar}>
          <h2 className="section__title">{t.pdp.similar}</h2>
          <div className="grid">
            {similar.map((p) => (
              <ProductCard key={p.id} p={p} t={t} />
            ))}
          </div>
        </section>
      ) : null}
    </article>
  );
}
