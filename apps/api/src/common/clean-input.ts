import type { NextFunction, Request, Response } from 'express';

// Postgres cannot store the NUL character in text. A request carrying one
// (%00 in the address, "\u0000" in JSON) used to end as a 500 on most routes:
// harmless to the data, but anyone could ring the error alarms at will and
// bury a real fault in the noise (SEC-21). No honest client sends one, so it
// is refused before it reaches a handler.

const NUL = '\u0000';

/** True when a string, or any key or string inside a JSON value, carries NUL. */
export function hasNul(value: unknown, depth = 0): boolean {
  if (typeof value === 'string') return value.includes(NUL);
  if (value === null || typeof value !== 'object' || depth > 12) return false;
  if (Array.isArray(value)) return value.some((v) => hasNul(v, depth + 1));
  for (const [k, v] of Object.entries(value)) {
    if (k.includes(NUL) || hasNul(v, depth + 1)) return true;
  }
  return false;
}

/** %00 as written, or as it reads after decoding (%2500 is not one). */
export function urlHasNul(url: string): boolean {
  return /%00/i.test(url) || url.includes(NUL);
}

/** After the body parser: refuse NUL in the address or the JSON body with 400. */
export function rejectNul() {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!urlHasNul(req.originalUrl ?? req.url ?? '') && !hasNul(req.body)) return next();
    res
      .status(400)
      .type('application/problem+json')
      .json({
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        detail: 'O pedido tem caracteres que não são aceites.',
        instance: (req.originalUrl ?? req.url ?? '')
          .split('?')[0]!
          .slice(0, 200)
          .replace(/%00/gi, ''),
      });
  };
}
