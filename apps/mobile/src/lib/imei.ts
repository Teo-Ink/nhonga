/** 15 digits with a valid check digit, however they are typed (TRUST-01). */
export function isImei(raw: string): boolean {
  const d = raw.replace(/[\s-]/g, '');
  if (!/^\d{15}$/.test(d) || /^(\d)\1+$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    const n = Number(d.charAt(i));
    sum += i % 2 === 0 ? n : n > 4 ? n * 2 - 9 : n * 2;
  }
  return sum % 10 === 0;
}
