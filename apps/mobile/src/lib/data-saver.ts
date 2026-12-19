import { useSyncExternalStore } from 'react';
import * as SecureStore from 'expo-secure-store';
import { API_URL, imageUri } from './api';
import { webUrlFor } from './social';
import { thumbPath, type PhotoUse } from './thumbs';

// "Poupar dados" in the app (GROW-04): a switch on the account screen. With
// it on, listing photos come smaller and lighter from the website's image
// optimiser (the same one the website uses), at quality 40.

const KEY = 'nhonga.save-data';
const WEB_URL = webUrlFor(API_URL, process.env.EXPO_PUBLIC_WEB_URL);

let on = false;
const listeners = new Set<() => void>();

void SecureStore.getItemAsync(KEY)
  .then((v) => {
    on = v === '1';
    listeners.forEach((l) => l());
  })
  .catch(() => {});

export function setDataSaver(next: boolean): void {
  on = next;
  listeners.forEach((l) => l());
  void SecureStore.setItemAsync(KEY, next ? '1' : '0').catch(() => {});
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useDataSaver(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => on,
    () => false,
  );
}

/** The address to load a photo from, at the size it is shown. */
export function photoUri(
  url: string | null | undefined,
  use: PhotoUse,
  saver: boolean,
): string | null {
  return thumbPath(WEB_URL, url, use, saver) ?? imageUri(url);
}
