import { useSyncExternalStore } from 'react';
import * as SecureStore from 'expo-secure-store';
import { applyLang, getLang, type Lang } from './i18n';

// Saves the language the person chose, and restores it at start. On the very
// first opening nothing is saved yet: the app then asks, once, before showing
// anything else (components/LanguageWelcome).
const KEY = 'nhonga.lang';

/** `loading` until the phone answered; `needed` when no language was chosen yet. */
export type LangChoice = 'loading' | 'needed' | 'done';
let choice: LangChoice = 'loading';
const listeners = new Set<() => void>();
function setChoice(next: LangChoice): void {
  if (next === choice) return;
  choice = next;
  listeners.forEach((l) => l());
}

void SecureStore.getItemAsync(KEY)
  .then((v) => {
    if (v === 'pt' || v === 'en') {
      applyLang(v);
      setChoice('done');
    } else {
      setChoice('needed');
    }
  })
  // The phone could not be read: carry on in Portuguese, do not block the app.
  .catch(() => setChoice('done'));

export function setLang(next: Lang): void {
  applyLang(next);
  setChoice('done');
  void SecureStore.setItemAsync(KEY, next).catch(() => {});
}

/** The same answer outside React (tests, and code that is not a component). */
export function langChoice(): LangChoice {
  return choice;
}

/** Whether the first-opening language question still has to be asked. */
export function useLangChoice(): LangChoice {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => choice,
    () => 'loading' as LangChoice,
  );
}

export { getLang };
