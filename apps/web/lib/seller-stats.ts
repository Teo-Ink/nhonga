// Numbers for the seller's statistics cards (A minha loja).

/** "1.234" in Mozambican Portuguese (a dot between thousands). */
export function statNumber(n: number): string {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Share of views that became a contact, as "12,5%", or null without views. */
export function contactRate(views: number, contacts: number): string | null {
  if (!(views > 0)) return null;
  const pct = Math.min(100, (contacts / views) * 100);
  const text = pct >= 10 || pct === 0 ? String(Math.round(pct)) : pct.toFixed(1).replace('.', ',');
  return `${text}%`;
}

/** "4,5" for an average rating, or null before the first review. */
export function ratingText(avg: number | null, count: number): string | null {
  if (avg === null || !(count > 0)) return null;
  return avg.toFixed(1).replace('.', ',');
}
