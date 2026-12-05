import { getAd } from '../../lib/api';
import type { Dictionary } from '../../lib/i18n/index';

// The thin strip above the home page, sold as the 'topstrip' ad slot (ADS-02):
// the advertiser's line on the left, a lighter slanted end with the button.
// It is marked "Publicidade" like every other slot. With no campaign live it
// carries Nhonga's own line and invites businesses to book it.
export async function TopStrip({ t }: { t: Dictionary }) {
  const ad = await getAd('topstrip');
  if (!ad) {
    return (
      <a className="promostrip" href="/anunciar">
        <span className="promostrip__text">
          Publicar no Nhonga é grátis. <strong>A sua marca pode estar aqui</strong>
        </span>
        <span className="promostrip__end">
          <span className="promostrip__cta">{t.ads.advertise.cta}</span>
          <span aria-hidden="true">→</span>
        </span>
      </a>
    );
  }
  return (
    <a
      className="promostrip promostrip--ad"
      href={`/api/spot/${ad.id}/click`}
      target="_blank"
      rel="noopener noreferrer sponsored"
    >
      <span className="promostrip__label">{t.ads.label}</span>
      <span className="promostrip__text">
        <strong>{ad.advertiser}</strong>
        {ad.headline ? <>: {ad.headline}</> : null}
      </span>
      <span className="promostrip__end">
        <span className="promostrip__cta">{t.ads.strip_cta}</span>
        <span aria-hidden="true">→</span>
      </span>
    </a>
  );
}
