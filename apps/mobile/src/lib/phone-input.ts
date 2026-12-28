// The phone number field of the sign-in screens: +258 is shown in front, the
// person types or pastes the 9-digit number and sees it spaced like a
// Mozambican number. Same rules as the website and the API (packages/shared).

const OPERATOR: Readonly<Record<string, string>> = {
  '82': 'Tmcel',
  '83': 'Tmcel',
  '84': 'Vodacom',
  '85': 'Vodacom',
  '86': 'Movitel',
  '87': 'Movitel',
};

/** The national number as typed or pasted, spaced "84 123 4567". */
export function formatPhone(raw: string): string {
  let d = raw.replace(/\D/g, '');
  // Someone typing +258 or 00258 digit by digit: a Mozambican mobile number
  // never starts with 0 or 2, so those digits stay as typed until the number
  // itself begins, and are then dropped.
  if ('00258'.startsWith(d) || '258'.startsWith(d)) return d;
  if (d.startsWith('00258')) d = d.slice(5);
  else if (d.startsWith('258')) d = d.slice(3);
  d = d.slice(0, 9);
  return [d.slice(0, 2), d.slice(2, 5), d.slice(5)].filter(Boolean).join(' ');
}

/** The 9 digits to send to the API. */
export function phoneDigits(formatted: string): string {
  return formatted.replace(/\D/g, '');
}

/** The network of a complete, valid number ("Vodacom"), or null. */
export function phoneOperator(formatted: string): string | null {
  const d = phoneDigits(formatted);
  if (d.length !== 9) return null;
  return OPERATOR[d.slice(0, 2)] ?? null;
}

/** Only digits, at most six: what the code boxes keep. */
export function cleanCode(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 6);
}

/** The six-digit code inside the text of an SMS, or ''. */
export function codeFromSms(text: string): string {
  return /(?:^|\D)(\d{6})(?!\d)/.exec(text)?.[1] ?? '';
}
