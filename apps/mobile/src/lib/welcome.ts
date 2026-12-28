// The first opening of the app (UX-32). Free of React and Expo imports, so it
// can be unit-tested with Node alone.
import type { Lang } from './i18n';

/** The provinces, written here so that the first screens never wait on the network. */
export const PROVINCES: readonly { code: string; name: string }[] = [
  { code: 'CDL', name: 'Cabo Delgado' },
  { code: 'GAZ', name: 'Gaza' },
  { code: 'INH', name: 'Inhambane' },
  { code: 'MAN', name: 'Manica' },
  { code: 'MPM', name: 'Maputo Cidade' },
  { code: 'MPT', name: 'Maputo Província' },
  { code: 'NAM', name: 'Nampula' },
  { code: 'NIA', name: 'Niassa' },
  { code: 'SOF', name: 'Sofala' },
  { code: 'TET', name: 'Tete' },
  { code: 'ZAM', name: 'Zambézia' },
];

/** The phone's language, when it is one of ours; Portuguese otherwise. */
export function phoneLang(locale: string | undefined): Lang {
  return /^en\b/i.test(locale ?? '') ? 'en' : 'pt';
}

const WEEK = 7 * 24 * 60 * 60 * 1000;

/** After "Agora não" about notices, a week goes by before asking again. */
export function mayAskAgain(lastNo: string | null, now: number): boolean {
  const at = Number(lastNo);
  return !lastNo || !Number.isFinite(at) || now - at > WEEK;
}
