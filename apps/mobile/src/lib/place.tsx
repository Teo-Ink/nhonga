import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import * as SecureStore from 'expo-secure-store';
import { parsePlace, type Place } from './place-store';

export type { Place } from './place-store';

// The province the person is browsing (UX-15 on the app): chosen once, kept on
// the device, and used by the home feed and the search. `null` = whole country.
const STORE_KEY = 'nhonga_place';

interface PlaceValue {
  place: Place | null;
  setPlace: (p: Place | null) => void;
  /** True once the stored choice has been read. */
  ready: boolean;
}

const PlaceContext = createContext<PlaceValue | null>(null);

export function PlaceProvider({ children }: { children: ReactNode }) {
  const [place, setPlaceState] = useState<Place | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    SecureStore.getItemAsync(STORE_KEY)
      .then((raw) => {
        if (active) setPlaceState(parsePlace(raw));
      })
      .catch(() => {
        /* storage unavailable: the whole country is a fine default */
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const setPlace = useCallback((p: Place | null) => {
    setPlaceState(p);
    const write = p
      ? SecureStore.setItemAsync(STORE_KEY, JSON.stringify(p))
      : SecureStore.deleteItemAsync(STORE_KEY);
    write.catch(() => {
      /* the choice still holds for this session */
    });
  }, []);

  const value = useMemo(() => ({ place, setPlace, ready }), [place, setPlace, ready]);
  return <PlaceContext.Provider value={value}>{children}</PlaceContext.Provider>;
}

export function usePlace(): PlaceValue {
  const v = useContext(PlaceContext);
  if (!v) throw new Error('usePlace must be used inside <PlaceProvider>');
  return v;
}
