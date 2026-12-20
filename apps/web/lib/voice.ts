// Voice for the support assistant (AI-07): the pure parts, so they can be
// tested without a browser. Listening uses the browser's speech recognition
// and speaking uses its speech synthesis; nothing here records or sends audio.

/** The language tag given to speech recognition and synthesis. */
export function speechLang(locale: string): string {
  return locale.toLowerCase().startsWith('en') ? 'en-US' : 'pt-PT';
}

export interface VoiceLike {
  readonly lang: string;
  readonly localService?: boolean;
  readonly default?: boolean;
}

/**
 * The best installed voice for a language: an exact match first (pt-PT), then
 * any voice of the same language (pt-BR is fine for Portuguese). A voice that
 * works offline is preferred, because data is expensive.
 */
export function pickVoice<V extends VoiceLike>(voices: readonly V[], lang: string): V | null {
  const norm = (l: string): string => l.replace('_', '-').toLowerCase();
  const want = norm(lang);
  const base = want.split('-')[0]!;
  const score = (v: V): number => {
    const l = norm(v.lang);
    if (l !== want && l.split('-')[0] !== base) return -1;
    return (l === want ? 4 : 0) + (v.localService ? 2 : 0) + (v.default ? 1 : 0);
  };
  let best: V | null = null;
  let bestScore = -1;
  for (const v of voices) {
    const s = score(v);
    if (s > bestScore) {
      best = v;
      bestScore = s;
    }
  }
  return best;
}

/**
 * Text as it should be spoken: web addresses and path-like words are dropped
 * (a voice reading "barra ajuda" helps nobody), "MT" is said as "meticais" and
 * long answers are cut at a sentence so the voice does not go on for minutes.
 */
export function speakable(text: string, maxChars = 600): string {
  let out = text
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/(^|\s)\/[a-z0-9/_-]+/gi, ' ')
    .replace(/(\d)\s*MT\b/g, '$1 meticais')
    .replace(/[«»"“”]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (out.length > maxChars) {
    const cut = out.slice(0, maxChars);
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
    out = end > maxChars / 2 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`;
  }
  return out;
}

/** The words heard, from a speech-recognition result list. */
export function heardText(results: ArrayLike<ArrayLike<{ transcript: string }>>): string {
  let text = '';
  for (let i = 0; i < results.length; i++) text += `${results[i]?.[0]?.transcript ?? ''} `;
  return text.replace(/\s+/g, ' ').trim().slice(0, 2000);
}
