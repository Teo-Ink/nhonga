// The company behind Nhonga, in one place (GTM-10, action A2). The Terms, the
// Privacy Policy, the advertising page and the campaign report all read it.
// When the owner sends the missing details, fill them in here: every page
// changes together. A field left null shows as a [blank] on the page, and
// `node scripts/smoke.mjs` reports it.
export const COMPANY = {
  legalName: 'TC Consultoria e Soluções, SU, Lda.',
  /** Número Único de Identificação Tributária. */
  nuit: null as string | null,
  /** Street address of the registered office, without the city. */
  address: null as string | null,
  city: 'Tete',
  /** Certidão de registo comercial (número da entidade legal). */
  commercialRegistry: null as string | null,
  /** INTIC registration or licence for the online platform. */
  intic: null as string | null,
  email: 'ceo@tcconsultoria.co.mz',
  /** As shown to people; WhatsApp works on the same number. */
  phone: '+258 84 287 2010',
} as const;

/** The details still missing, by label (empty when the company is complete). */
export function missingCompanyDetails(c: typeof COMPANY = COMPANY): string[] {
  const missing: string[] = [];
  if (!c.nuit) missing.push('NUIT');
  if (!c.address) missing.push('morada');
  if (!c.commercialRegistry) missing.push('registo comercial');
  if (!c.intic) missing.push('INTIC');
  return missing;
}
