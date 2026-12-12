import * as SecureStore from 'expo-secure-store';
import { applyLang, getLang, type Lang } from './i18n';

// Saves the language chosen on the account screen, and restores it at start.
const KEY = 'nhonga.lang';

void SecureStore.getItemAsync(KEY)
  .then((v) => {
    if (v === 'pt' || v === 'en') applyLang(v);
  })
  .catch(() => {});

export function setLang(next: Lang): void {
  applyLang(next);
  void SecureStore.setItemAsync(KEY, next).catch(() => {});
}

export { getLang };
