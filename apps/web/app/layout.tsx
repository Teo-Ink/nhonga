import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { headers } from 'next/headers';
import localFont from 'next/font/local';
import { Header } from '../components/Header';
import { Footer } from '../components/Footer';
import { getProvinces, type Province } from '../lib/api';
import { BottomNav } from '../components/BottomNav';
import { SessionProvider } from '../components/auth/SessionProvider';
import { PhoneGate } from '../components/auth/PhoneGate';
import { DictProvider } from '../components/i18n/DictProvider';
import { ChatWidget } from '../components/support/ChatWidget';
import { PwaProvider } from '../components/pwa/PwaProvider';
import { ErrorReporter } from '../components/ErrorReporter';
import { getDictionary } from '../lib/i18n/index';
import { isIndexable, siteOrigin } from '../lib/site';
import './globals.css';
import './ux.css';
import './theme-b2b.css';

// Type system (DESIGN-04): Inter for everything, headings included. next/font
// self-hosts it (no runtime request to Google) and exposes it as a CSS
// variable that tokens.css maps to --font-sans / --font-display.
// Self-hosted from app/fonts (Fontsource, latin subset, which covers
// Portuguese), so builds need no network access to Google Fonts (WEB-03).
// Licences: app/fonts/LICENSE-*.txt.
const inter = localFont({
  src: './fonts/inter-latin-wght-normal.woff2',
  weight: '100 900',
  display: 'swap',
  variable: '--font-inter',
});

const SITE_TITLE = 'Nhonga — Compre e venda em Moçambique';
const SITE_DESCRIPTION =
  'Classificados de Moçambique: compre e venda viaturas, imóveis, telemóveis e muito mais perto de si.';

// Site-wide defaults, including the Open Graph card used when any page is
// shared on WhatsApp or Facebook (WEB-02). Pages override title, description
// and image. Outside production, every page is marked noindex.
export async function generateMetadata(): Promise<Metadata> {
  const origin = await siteOrigin();
  return {
    metadataBase: new URL(origin),
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    manifest: '/manifest.webmanifest',
    applicationName: 'Nhonga',
    appleWebApp: { capable: true, statusBarStyle: 'default', title: 'Nhonga' },
    icons: {
      icon: [
        { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
        { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      ],
      apple: [{ url: '/icons/icon-180.png', sizes: '180x180' }],
    },
    openGraph: {
      type: 'website',
      siteName: 'Nhonga',
      locale: 'pt_MZ',
      title: SITE_TITLE,
      description: SITE_DESCRIPTION,
      images: [{ url: '/icons/icon-512.png', width: 512, height: 512, alt: 'Nhonga' }],
    },
    twitter: { card: 'summary', title: SITE_TITLE, description: SITE_DESCRIPTION },
    ...(isIndexable() ? {} : { robots: { index: false, follow: false } }),
  };
}

export const viewport = {
  // Browser/status bar = the header colour (tokens.css --header-bg).
  // The site opens in the light theme whatever the device setting (UX-16), so
  // there is one colour here.
  themeColor: '#0aa557',
};

// Before first paint, restore the theme and the "poupar dados" preference so
// there is no flash of the wrong theme or of the hero video on data-saver.
const bootScript = `(function(){try{var d=document.documentElement;var t=localStorage.getItem('theme');d.setAttribute('data-theme',t==='dark'?'dark':'light');if(localStorage.getItem('nhonga:save-data')==='1'){d.setAttribute('data-save-data','on');document.cookie='nhonga_sd=1; path=/; max-age=31536000; samesite=lax';}}catch(e){}})();`;

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { locale, t } = await getDictionary();
  // The header's location chip needs the province list on every page. Eleven
  // short rows; if the API is down the chip is simply not shown.
  let provinces: Province[] = [];
  try {
    provinces = await getProvinces();
  } catch {
    provinces = [];
  }
  // Per-request CSP nonce from middleware.ts (SEC-10).
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    // Light is the default theme (UX-16): dark is used only when the person
    // chose it with the header switch. The no-flash script applies that stored
    // choice before hydration, so the server markup can differ from the client.
    <html lang={locale} data-theme="light" className={inter.variable} suppressHydrationWarning>
      <head>
        {/* Browsers hide a nonce after the page loads (nonce="" in the DOM), so
            React would report a mismatch on every page; the value is right. */}
        <script
          nonce={nonce}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: bootScript }}
        />
      </head>
      {/* Browser extensions (e.g. ColorZilla's cz-shortcut-listen) mutate body
          before hydration; suppress the resulting attribute mismatch. */}
      <body suppressHydrationWarning>
        <span id="top" />
        <a href="#main" className="skip-link">
          {locale === 'pt' ? 'Saltar para o conteúdo' : 'Skip to content'}
        </a>
        <DictProvider locale={locale}>
          <SessionProvider>
            <Header t={t} locale={locale} provinces={provinces} />
            <main id="main" className="container">
              {children}
            </main>
            <Footer t={t} locale={locale} />
            <BottomNav t={t.common} />
            <ChatWidget t={t.assistant} locale={locale} />
            <PwaProvider t={t.pwa} />
            <ErrorReporter />
            <PhoneGate />
          </SessionProvider>
        </DictProvider>
      </body>
    </html>
  );
}
