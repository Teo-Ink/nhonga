import { useSyncExternalStore } from 'react';
import { EN } from './i18n-en';

// The app in Portuguese and English (APP-I18N), like the website.
//
// The Portuguese text is the key: screens call t('Entrar') and get "Entrar",
// or "Sign in" when the app is in English. Words between braces are filled
// in: t('Restam {n} lugares', { n: 3 }). A test checks that every text the
// screens pass to t() has its English in i18n-en.ts.
//
// This file has no Expo imports, so plain Node tests can use it; the choice
// is saved on the phone by i18n-store.ts.

export type Lang = 'pt' | 'en';

// Portuguese until the person chooses English on the account screen.
let lang: Lang = 'pt';
const listeners = new Set<() => void>();

export function getLang(): Lang {
  return lang;
}

/** Changes the language now; i18n-store.ts saves it. */
export function applyLang(next: Lang): void {
  if (next === lang) return;
  lang = next;
  listeners.forEach((l) => l());
}

export function subscribeLang(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useLang(): Lang {
  return useSyncExternalStore(
    subscribeLang,
    () => lang,
    () => 'pt' as Lang,
  );
}

/** The text in the app's language, with {words} filled in. */
export function t(pt: string, vars?: Record<string, string | number>): string {
  const s = lang === 'en' ? (EN[pt] ?? pt) : pt;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** For dates and numbers: "pt-PT" or "en-GB". */
export function locale(): string {
  return lang === 'en' ? 'en-GB' : 'pt-PT';
}
