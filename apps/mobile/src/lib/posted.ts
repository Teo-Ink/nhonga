import { t } from './i18n';
// "hoje", "ontem", "há 5 dias": how long ago a listing was published, in the
// same words as the website. Returns null when there is no usable date.
export function postedLabel(
  iso: string | null | undefined,
  now: number = Date.now(),
): string | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return null;
  const days = Math.floor((now - at) / 86_400_000);
  if (days <= 0) return t('hoje');
  if (days === 1) return t('ontem');
  if (days < 14) return t('há {n} dias', { n: days });
  if (days < 60) return t('há {n} semanas', { n: Math.floor(days / 7) });
  return t('há {n} meses', { n: Math.floor(days / 30) });
}
