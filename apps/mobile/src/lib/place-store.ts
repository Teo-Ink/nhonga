// What the app keeps on the device about the chosen province. Free of React
// and Expo imports so it can be unit-tested with Node alone.
export interface Place {
  code: string;
  name: string;
}

/** A stored value is only trusted when it has the two short strings we wrote. */
export function parsePlace(raw: string | null): Place | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { code?: unknown; name?: unknown };
    if (typeof v.code !== 'string' || typeof v.name !== 'string') return null;
    if (!/^[A-Z]{2,4}$/.test(v.code) || v.name.length === 0 || v.name.length > 60) return null;
    return { code: v.code, name: v.name };
  } catch {
    return null;
  }
}
