import { COMPANY } from './company';
import { CATEGORY_SLUGS } from './site';
import type { Locale } from './i18n/index';

// What each category page is called for people who arrive from a search engine
// (SEO-01): the words they type ("carros à venda"), not the menu's short label.
// No cities or brands here unless there are listings to back them.
export type CategorySlug = (typeof CATEGORY_SLUGS)[number];
export interface CategorySeo {
  title: string;
  h1: string;
  description: string;
}

export function isCategorySlug(slug: string): slug is CategorySlug {
  return (CATEGORY_SLUGS as readonly string[]).includes(slug);
}

const PT: Record<CategorySlug, CategorySeo> = {
  viaturas: {
    title: 'Carros à venda em Moçambique',
    h1: 'Carros e outras viaturas à venda',
    description:
      'Carros, motas e outras viaturas à venda em Moçambique, com preços em meticais e fotografias. Compare e fale directamente com o vendedor.',
  },
  imoveis: {
    title: 'Casas à venda e para arrendar em Moçambique',
    h1: 'Casas, apartamentos e terrenos',
    description:
      'Casas, apartamentos e terrenos para comprar ou arrendar em Moçambique. Veja preços e fotografias, e visite sempre antes de pagar.',
  },
  telemoveis: {
    title: 'Telemóveis à venda em Moçambique: preços',
    h1: 'Telemóveis à venda',
    description:
      'Compare preços de telemóveis novos e usados em Moçambique, em meticais, e fale directamente com o vendedor.',
  },
  electronica: {
    title: 'Computadores, TV e electrónica em Moçambique',
    h1: 'Computadores, televisores e electrónica',
    description:
      'Computadores, televisores e acessórios novos e usados à venda em Moçambique, com preços em meticais.',
  },
  moda: {
    title: 'Roupa, calçado e capulanas em Moçambique',
    h1: 'Roupa, calçado e capulanas',
    description:
      'Roupa, capulanas, calçado e acessórios à venda em Moçambique, de lojas e de particulares.',
  },
  casa: {
    title: 'Móveis e electrodomésticos em Moçambique',
    h1: 'Móveis, electrodomésticos e cozinha',
    description:
      'Móveis, electrodomésticos e artigos de cozinha à venda em Moçambique, novos e usados.',
  },
  alimentacao: {
    title: 'Alimentos e bebidas à venda em Moçambique',
    h1: 'Alimentos e bebidas',
    description:
      'Produtos alimentares e bebidas à venda em Moçambique, directamente de quem vende.',
  },
  beleza: {
    title: 'Perfumes e beleza à venda em Moçambique',
    h1: 'Perfumes e produtos de beleza',
    description:
      'Perfumes, maquilhagem e produtos de beleza à venda em Moçambique, com preços em meticais. Fale directamente com o vendedor.',
  },
  servicos: {
    title: 'Serviços e profissionais em Moçambique',
    h1: 'Serviços e profissionais',
    description:
      'Encontre profissionais e serviços em Moçambique. Peça um orçamento e combine directamente.',
  },
  eventos: {
    title: 'Eventos em Moçambique',
    h1: 'Eventos',
    description: 'Eventos em Moçambique: veja datas, locais e preços, e fale com quem organiza.',
  },
};

const EN: Record<CategorySlug, string> = {
  viaturas: 'Cars and other vehicles for sale',
  imoveis: 'Houses, flats and land',
  telemoveis: 'Phones for sale',
  electronica: 'Computers, TVs and electronics',
  moda: 'Clothes, shoes and capulanas',
  casa: 'Furniture, appliances and kitchen',
  alimentacao: 'Food and drink',
  beleza: 'Perfume and beauty products',
  servicos: 'Services and professionals',
  eventos: 'Events',
};

/** Title and description are always Portuguese: one address, one language in Google. */
export function categorySeo(slug: CategorySlug, locale: Locale = 'pt'): CategorySeo {
  return locale === 'en' ? { ...PT[slug], h1: EN[slug] } : PT[slug];
}

/** JSON-LD text that can never close its own script element. */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

export function breadcrumbLd(origin: string, items: { name: string; path: string }[]): unknown {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((i, n) => ({
      '@type': 'ListItem',
      position: n + 1,
      name: i.name,
      item: `${origin}${i.path}`,
    })),
  };
}

/**
 * Who runs the site, on the home page: tells Google that "Nhonga" here is a
 * marketplace, not only the everyday word. Add the official profiles as
 * `sameAs` once they are confirmed.
 */
export function organizationLd(origin: string): string {
  const org = `${origin}/#org`;
  return jsonLd({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': org,
        name: 'Nhonga',
        legalName: COMPANY.legalName,
        url: `${origin}/`,
        logo: `${origin}/icons/icon-512.png`,
        email: COMPANY.email,
        address: {
          '@type': 'PostalAddress',
          addressLocality: COMPANY.city,
          addressCountry: 'MZ',
        },
      },
      {
        '@type': 'WebSite',
        '@id': `${origin}/#site`,
        name: 'Nhonga',
        alternateName: 'Nhonga Moçambique',
        url: `${origin}/`,
        inLanguage: 'pt-MZ',
        publisher: { '@id': org },
      },
    ],
  });
}

/** Schema.org condition, only when the seller stated one. */
export function itemCondition(attributes: Record<string, string>): string | undefined {
  const v = (attributes['Estado'] ?? attributes['estado'] ?? '').trim().toLowerCase();
  if (/^(usad|semi)/.test(v)) return 'https://schema.org/UsedCondition';
  if (/^nov/.test(v)) return 'https://schema.org/NewCondition';
  if (/^recondicionad/.test(v)) return 'https://schema.org/RefurbishedCondition';
  return undefined;
}

/**
 * The share picture for pages without one of their own. A page that sets
 * `openGraph` replaces the layout's whole block, picture included (SITE-05).
 */
export const SHARE_IMAGE = [{ url: '/icons/icon-512.png', width: 512, height: 512, alt: 'Nhonga' }];

/** A shop page: the trail and who the shop is. No rating or address is claimed. */
export function shopLd(origin: string, shop: { slug: string; name: string }): string {
  const path = `/loja/${encodeURIComponent(shop.slug)}`;
  return jsonLd({
    '@context': 'https://schema.org',
    '@graph': [
      breadcrumbLd(origin, [
        { name: 'Nhonga', path: '/' },
        { name: shop.name, path },
      ]),
      { '@type': 'Organization', name: shop.name, url: `${origin}${path}` },
    ],
  });
}

/** RFC 9116. `Expires` is required; a year at most is the advice. */
export function securityTxt(origin: string, email: string, now: Date): string {
  const expires = new Date(now.getTime() + 180 * 86_400_000);
  expires.setUTCHours(0, 0, 0, 0);
  return [
    `Contact: mailto:${email}`,
    `Expires: ${expires.toISOString()}`,
    'Preferred-Languages: pt, en',
    `Canonical: ${origin}/.well-known/security.txt`,
    '',
  ].join('\n');
}
