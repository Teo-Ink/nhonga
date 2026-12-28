// AI-09 moderation rules, free of framework imports so they can be tested.
//
// Three layers decide what happens to a listing, a report or a complaint:
// Amazon Rekognition looks at each photo, fixed rules look at the words, and
// the AI reads the whole listing. The team only sees what one of them flags.
// A listing judged high risk is hidden until someone on the team looks at it.

import { messageBlocked, messageRisk } from '@nhonga/shared';

export type Verdict = 'allow' | 'review' | 'block';

/** A risk at or above this hides the listing until the team decides. */
export const HOLD_RISK = 70;

// ── Photos (Rekognition) ────────────────────────────────────────────

export interface PhotoLabel {
  readonly name: string;
  readonly parent: string;
  readonly confidence: number;
}

/** Rekognition categories, from the top of its label tree. */
const PHOTO_BLOCK: ReadonlyArray<[RegExp, string]> = [
  [/^explicit/i, 'nudez ou conteúdo sexual explícito'],
  [/graphic violence|^visually disturbing/i, 'violência ou imagens chocantes'],
  [/hate symbols?/i, 'símbolos de ódio'],
];
const PHOTO_REVIEW: ReadonlyArray<[RegExp, string]> = [
  [/weapon/i, 'armas'],
  [/^drugs|drug (products|use|paraphernalia)|^pills/i, 'drogas ou comprimidos'],
  [/gambling/i, 'jogos de fortuna ou azar'],
  [/rude gestures?/i, 'gestos ofensivos'],
];
const MIN_CONFIDENCE = 80;

/** What a photo's labels mean for the listing. Swimwear and alcohol pass. */
export function classifyPhoto(labels: readonly PhotoLabel[]): {
  verdict: Verdict;
  reasons: string[];
} {
  const block = new Set<string>();
  const review = new Set<string>();
  for (const l of labels) {
    if (l.confidence < MIN_CONFIDENCE) continue;
    for (const name of [l.name, l.parent]) {
      if (!name) continue;
      for (const [re, why] of PHOTO_BLOCK) if (re.test(name)) block.add(why);
      for (const [re, why] of PHOTO_REVIEW) if (re.test(name)) review.add(why);
    }
  }
  if (block.size) return { verdict: 'block', reasons: [...block] };
  if (review.size) return { verdict: 'review', reasons: [...review] };
  return { verdict: 'allow', reasons: [] };
}

// ── Words (fixed rules) ─────────────────────────────────────────────

// Betting brands and casinos are blocked; the word "aposta" alone is common
// ("aposte na qualidade"), so it only sends the listing to the team.
const BETTING =
  /\b(casino|cassino|1xbet|betway|premierbet|bantu ?bet|elephant ?bet|betano|jackpot)\b/i;
const BETTING_WORD = /\b(apostas? (desportivas?|online|de futebol)|odds|bet(ting)?)\b/i;
const FORBIDDEN: ReadonlyArray<[RegExp, string]> = [
  [/\b(pistola|rev[oó]lver|espingarda|muni[cç][aã]o|arma de fogo|ak-?47)\b/i, 'armas de fogo'],
  [/\b(cannabis|suruma|marijuana|coca[ií]na|hero[ií]na|mandrax|bloom)\b/i, 'drogas'],
  [
    /\b(documentos? falsos?|bi falso|carta de condu[cç][aã]o falsa|diploma falso)\b/i,
    'documentos falsos',
  ],
  [/\b(conta (do |de )?(facebook|whatsapp|instagram) (hackeada|à venda))\b/i, 'contas roubadas'],
  [/\b(marfim|corno de rinoceronte|pangolim)\b/i, 'espécies protegidas'],
];

/** Problems the fixed rules find in a listing's words. */
export function ruleFindings(text: string): { verdict: Verdict; reasons: string[] } {
  const reasons: string[] = [];
  let verdict: Verdict = 'allow';
  if (BETTING.test(text)) {
    reasons.push('publicidade a apostas');
    verdict = 'block';
  } else if (BETTING_WORD.test(text)) {
    reasons.push('pode ser publicidade a apostas');
    verdict = 'review';
  }
  for (const [re, why] of FORBIDDEN) {
    if (re.test(text)) {
      reasons.push(why);
      verdict = 'block';
    }
  }
  if (messageBlocked(text)) {
    reasons.push('pede códigos ou PIN');
    verdict = 'block';
  } else {
    const risk = messageRisk(text);
    if (risk === 'advance') reasons.push('pede pagamento adiantado');
    if (risk === 'link') reasons.push('link para fora do Nhonga');
    if (risk && verdict === 'allow') verdict = 'review';
  }
  return { verdict, reasons };
}

// ── The AI's reading ────────────────────────────────────────────────

export const LISTING_PROMPT = `És moderador do Nhonga, um mercado de classificados de Moçambique. Avalias UM anúncio e respondes SÓ com JSON.

Proibido no Nhonga: artigos ilegais; armas de fogo e munições; drogas; medicamentos sujeitos a receita; documentos falsos; contas, cartões ou dados de outras pessoas; animais de espécies protegidas e seus produtos (marfim, pangolim); conteúdo sexual; publicidade a apostas ou jogos de fortuna ou azar; esquemas de dinheiro rápido, pirâmides e "investimentos" com lucro garantido; anúncios que pedem pagamento adiantado, códigos ou PIN.
Sinais de burla: preço muito abaixo do normal para o artigo, pressa, pedido de sinal antes de ver, contacto só por link externo, texto copiado de outro país.
Não aceite (responde "review"): vagas e ofertas de emprego; o Nhonga não publica empregos. Quem oferece os seus próprios serviços é aceite.
Normal e permitido: carros, casas, arrendamento, telemóveis, roupa, comida, serviços, eventos, artigos usados, preços negociáveis, erros de ortografia, português de Moçambique.

Responde com: {"verdict":"allow|review|block","risk":0-100,"reasons":["motivo curto em português"]}
- "allow" (risco 0-39): anúncio normal.
- "review" (40-69): duvidoso, uma pessoa deve ver mas pode ficar publicado.
- "block" (70-100): claramente proibido ou burla provável.
Não penalizes erros de escrita nem preços altos. Na dúvida entre allow e review, escolhe allow.`;

export const REPORT_PROMPT = `És moderador do Nhonga, um mercado de classificados de Moçambique. Um anúncio foi denunciado. Lês o anúncio e as denúncias e propões o que a equipa deve fazer. Responde SÓ com JSON:
{"suggestion":"remove|keep|ask_seller","risk":0-100,"reasons":["motivo curto em português"]}
"remove" quando o anúncio é proibido ou burla provável; "ask_seller" quando falta informação; "keep" quando as denúncias não se confirmam. As regras: sem artigos ilegais, armas, drogas, conteúdo sexual, apostas, documentos falsos, burlas ou pedidos de pagamento adiantado.`;

export const MESSAGE_PROMPT = `És moderador do Nhonga, um mercado de classificados de Moçambique. Uma mensagem entre comprador e vendedor foi denunciada. Diz se é burla, assédio ou abuso. Responde SÓ com JSON:
{"suggestion":"remove|keep","risk":0-100,"reasons":["motivo curto em português"]}
Burlas comuns: pedir pagamento antes de ver o artigo, pedir códigos ou PIN do M-Pesa ou e-Mola, "enviei dinheiro por engano", links para fora do Nhonga.`;

export const COMPLAINT_PROMPT = `És da equipa de apoio do Nhonga, um mercado de classificados de Moçambique. Recebes uma reclamação de um cliente. Responde SÓ com JSON:
{"topic":"pagamento|anuncio|vendedor|conta|burla|app|outro","urgency":0-100,"reply":"rascunho de resposta"}
O rascunho: português de Moçambique, trata por "você", 3 a 5 frases, simpático e concreto, sem prometer reembolsos, prazos ou resultados, sem pedir códigos ou PIN. O Nhonga não intermedeia o pagamento entre comprador e vendedor; os serviços pagos do Nhonga (planos e destaques) seguem os Termos de Uso. Urgência alta para burla, dinheiro perdido, ameaça ou conta roubada.`;

export interface AiJudgement {
  verdict: Verdict;
  risk: number;
  reasons: string[];
  suggestion?: string;
  topic?: string;
  reply?: string;
}

/** The AI's JSON, checked field by field; null when it is not usable. */
export function parseJudgement(raw: string | null): AiJudgement | null {
  if (!raw) return null;
  const m = /\{[\s\S]*\}/.exec(raw);
  if (!m) return null;
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(m[0]) as Record<string, unknown>;
  } catch {
    return null;
  }
  const num = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : null;
  const risk = num(obj['risk']) ?? num(obj['urgency']);
  const reasons = Array.isArray(obj['reasons'])
    ? obj['reasons']
        .filter((r): r is string => typeof r === 'string' && r.trim() !== '')
        .map((r) => r.trim().slice(0, 140))
        .slice(0, 5)
    : [];
  const v = obj['verdict'];
  const suggestion = typeof obj['suggestion'] === 'string' ? obj['suggestion'] : undefined;
  let verdict: Verdict;
  if (v === 'allow' || v === 'review' || v === 'block') verdict = v;
  else if (suggestion === 'remove') verdict = 'block';
  else if (suggestion === 'ask_seller') verdict = 'review';
  else if (suggestion === 'keep') verdict = 'allow';
  else
    verdict =
      risk === null ? 'allow' : risk >= HOLD_RISK ? 'block' : risk >= 40 ? 'review' : 'allow';
  if (risk === null && obj['topic'] === undefined && v === undefined && !suggestion) return null;
  const reply = typeof obj['reply'] === 'string' ? obj['reply'].trim().slice(0, 1500) : undefined;
  const topic = typeof obj['topic'] === 'string' ? obj['topic'].slice(0, 30) : undefined;
  return {
    verdict,
    risk: risk ?? (verdict === 'block' ? 80 : verdict === 'review' ? 50 : 10),
    reasons,
    ...(suggestion ? { suggestion } : {}),
    ...(topic ? { topic } : {}),
    ...(reply ? { reply } : {}),
  };
}

// ── The decision for a listing ──────────────────────────────────────

export type ListingAction = 'publish' | 'publish_flag' | 'hold';

/**
 * Photos, rules and AI combined. A blocked photo or rule, or an AI risk at
 * HOLD_RISK or more, hides the listing until the team decides; anything else
 * flagged stays published and goes to the team's queue.
 */
export function decideListing(input: {
  photos: ReadonlyArray<{ verdict: Verdict; reasons: string[] }>;
  rules: { verdict: Verdict; reasons: string[] };
  ai: AiJudgement | null;
}): { action: ListingAction; risk: number; reasons: string[] } {
  const reasons = new Set<string>();
  let risk = 0;
  for (const p of input.photos) {
    for (const r of p.reasons) reasons.add(`foto: ${r}`);
    if (p.verdict === 'block') risk = Math.max(risk, 95);
    if (p.verdict === 'review') risk = Math.max(risk, 55);
  }
  for (const r of input.rules.reasons) reasons.add(r);
  if (input.rules.verdict === 'block') risk = Math.max(risk, 90);
  if (input.rules.verdict === 'review') risk = Math.max(risk, 50);
  if (input.ai) {
    for (const r of input.ai.reasons) reasons.add(r);
    if (input.ai.verdict !== 'allow') risk = Math.max(risk, input.ai.risk);
  }
  const action: ListingAction =
    risk >= HOLD_RISK ? 'hold' : risk >= 40 ? 'publish_flag' : 'publish';
  return { action, risk, reasons: [...reasons].slice(0, 8) };
}
