/** A company detail on a legal page: the value, or a visible [blank] for the
 *  lawyer and the owner to see (and for scripts/smoke.mjs to report). */
export function Fill({ value, blank }: { value: string | null; blank: string }) {
  return <strong>{value ?? `[${blank}]`}</strong>;
}
