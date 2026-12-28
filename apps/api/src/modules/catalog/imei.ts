// TRUST-01: the phone's IMEI, given by the seller and kept by Nhonga.

/** 15 digits with a valid check digit (Luhn), or null. Spaces and dashes are fine. */
export function parseImei(raw: string | undefined): string | null {
  const d = (raw ?? '').replace(/[\s-]/g, '');
  if (!/^\d{15}$/.test(d) || /^(\d)\1+$/.test(d)) return null;
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    let n = Number(d.charAt(i));
    if (i % 2 === 1) n = n > 4 ? n * 2 - 9 : n * 2;
    sum += n;
  }
  return sum % 10 === 0 ? d : null;
}

/** Takes the IMEI out of the public fields, whatever the case of its name. */
export function takeImei(attributes: Record<string, string> | undefined): {
  imei: string | null;
  rest: Record<string, string> | undefined;
} {
  if (!attributes) return { imei: null, rest: undefined };
  let imei: string | null = null;
  const rest: Record<string, string> = {};
  for (const [k, v] of Object.entries(attributes)) {
    if (k.trim().toLowerCase() === 'imei') imei = parseImei(String(v));
    else rest[k] = v;
  }
  return { imei, rest };
}
