'use client';
import { useEffect, useState } from 'react';

/** Photos a free account may put on one listing; Nhonga Pro plans allow more. */
export const FREE_PHOTO_LIMIT = 8;

/**
 * How many photos the signed-in seller's plan accepts on one listing. Starts at
 * the free limit and grows once the wallet answers, so the form is usable at
 * once and never offers more than the API will take.
 */
export function usePhotoLimit(signedIn: boolean): number {
  const [limit, setLimit] = useState(FREE_PHOTO_LIMIT);
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    void fetch('/api/wallet', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((w: { photoLimit?: unknown } | null) => {
        const n = Number(w?.photoLimit);
        if (live && Number.isInteger(n) && n >= FREE_PHOTO_LIMIT) setLimit(n);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [signedIn]);
  return limit;
}
