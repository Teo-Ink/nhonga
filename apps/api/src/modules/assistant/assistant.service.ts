import { Inject, Injectable, Logger, Optional, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { sql } from 'drizzle-orm';
import { DB } from '../../db/database.module.js';
import type { Db } from '../../db/types.js';
import type { AppConfig } from '../../config/config.schema.js';
import { AnthropicProvider } from './anthropic.provider.js';
import { buildSupportPrompt, plainReply } from './knowledge.js';
import type {
  AssistantProvider,
  ChatMessage,
  ChatReply,
  ImageInput,
  ListingDraft,
  SearchQueryResult,
} from './assistant.types.js';

export class AssistantError extends Error {
  constructor(
    message: string,
    readonly code: 'invalid_input' | 'upstream' | 'rate_limited',
  ) {
    super(message);
    this.name = 'AssistantError';
  }
}

const MAX_MESSAGES = 20;
const MAX_CONTENT = 2000;
const RATE_WINDOW_MS = 60_000;

// Rough Claude pricing for cost logging only (USD per 1M tokens; not billed by
// us). Order-of-magnitude is enough to spot runaway usage.
const USD_PER_M_INPUT = 3;
const USD_PER_M_OUTPUT = 15;

/** Per-client sliding-window limiter. In-memory: fine for a single instance;
 *  a multi-instance deployment would move this to Redis. */
class RateLimiter {
  private readonly hits = new Map<string, number[]>();
  constructor(private readonly perMinute: number) {}
  allow(clientId: string): boolean {
    const now = Date.now();
    const recent = (this.hits.get(clientId) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
    if (recent.length >= this.perMinute) {
      this.hits.set(clientId, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(clientId, recent);
    return true;
  }
}

// The support assistant's knowledge lives in knowledge.ts (AI-07). The contact
// is the public one shown on the site.
const SYSTEM_PROMPT = buildSupportPrompt({
  phone: '+258 84 287 2010',
  email: 'ceo@tcconsultoria.co.mz',
});

// Drafts a classifieds listing from the seller's rough notes. Honest: never
// invents features the seller did not mention; no misleading claims. Returns
// strict JSON so the web form can fill the title and description fields.
const LISTING_PROMPT = `És um assistente que ajuda vendedores do Nhonga (mercado de classificados de Moçambique) a escrever anúncios claros e honestos.

Regras:
- Escreve em português de Moçambique, tom simpático e direto.
- Usa APENAS a informação que o vendedor deu. NÃO inventes marca, estado, medidas, garantias nem preços que não foram indicados.
- Nada de linguagem enganosa ou exagerada ("melhor do mundo", "100% garantido").
- Título: no máximo 60 caracteres, específico e sem MAIÚSCULAS a gritar.
- Descrição: 2 a 4 frases úteis para o comprador; podes sugerir que combine a visita/entrega e que verifique o artigo.

Responde SÓ com JSON válido, sem texto à volta, no formato:
{"title": "…", "description": "…"}`;

// Known category slugs the vision model may suggest. Anything else is ignored.
const CATEGORY_SLUGS = [
  'viaturas',
  'imoveis',
  'empregos',
  'servicos',
  'eventos',
  'moda',
  'electronica',
  'telemoveis',
  'casa',
  'alimentacao',
  'beleza',
] as const;

// Drafts a listing from a PHOTO of the item (plus optional seller notes). Honest:
// describes only what is visibly in the photo / stated in the notes — never
// invents brand, condition, specs or price. Also suggests a category.
const PHOTO_PROMPT = `És um assistente que ajuda vendedores do Nhonga (classificados de Moçambique) a criar um anúncio a partir de uma FOTO do artigo.

Regras:
- Escreve em português de Moçambique, tom simpático e direto.
- Descreve APENAS o que se vê na foto (e nas notas do vendedor, se houver). NÃO inventes marca, modelo, estado, medidas, garantias nem preço se não forem claros.
- Se não tiveres a certeza de um detalhe, não o afirmes.
- Título: máximo 60 caracteres, específico, sem MAIÚSCULAS a gritar.
- Descrição: 2 a 4 frases úteis para o comprador.
- Sugere a categoria mais adequada, ESCOLHENDO uma destas (ou null se nenhuma encaixar): ${CATEGORY_SLUGS.join(', ')}.

Responde SÓ com JSON válido, sem texto à volta:
{"title": "…", "description": "…", "category": "<slug ou null>"}`;

// Turns a spoken phrase into a catalogue search. Keeps it to keywords (not a
// sentence) and may pick a category from the known list.
// Province codes the search understands (same as the province table).
const PROVINCE_CODES = [
  'MPM', // Maputo Cidade
  'MPT', // Maputo Província (Matola, Boane, Marracuene…)
  'GAZ',
  'INH',
  'SOF',
  'MAN',
  'TET',
  'ZAM',
  'NAM',
  'NIA',
  'CDL',
] as const;
const SEARCH_SORTS = ['price_asc', 'price_desc', 'newest'] as const;

const SEARCH_TEXT_PROMPT = `O utilizador está a pesquisar no Nhonga (classificados de Moçambique), por voz ou a escrever uma frase. Transforma o pedido numa pesquisa com filtros.

Regras:
- "query": só o artigo ou serviço e detalhes como marca e modelo, em palavras-chave curtas. NÃO incluas o local, o preço, nem palavras como "quero", "procuro", "barato", "até".
- "category": uma destas se encaixar, senão null: ${CATEGORY_SLUGS.join(', ')}.
- "province": o código da província se o pedido disser um local, senão null. Códigos: MPM (Maputo Cidade), MPT (Maputo Província: Matola, Boane, Marracuene…), GAZ (Gaza: Xai-Xai), INH (Inhambane: Maxixe, Vilankulo), SOF (Sofala: Beira), MAN (Manica: Chimoio), TET (Tete), ZAM (Zambézia: Quelimane), NAM (Nampula: Nacala), NIA (Niassa: Lichinga), CDL (Cabo Delgado: Pemba). "Maputo" sem mais é MPM.
- "place": o nome da cidade, vila, praia ou distrito se o pedido disser um local mais pequeno que a província (por exemplo "Bilene", "Vilankulo", "Matola", "Tofo"), escrito como se escreve em português; senão null. Preenche também "province".
- "minPrice" e "maxPrice": números inteiros em meticais se o pedido disser um preço ("até 500 mil" → maxPrice 500000; "entre 10 e 20 mil" → 10000 e 20000), senão null.
- "sort": "price_asc" se pedir barato ou o mais barato, "price_desc" se pedir o mais caro, "newest" se pedir recentes, senão null.
- Mantém o idioma do utilizador na "query".

Responde SÓ com JSON válido: {"query": "…", "category": "<slug ou null>", "province": "<código ou null>", "minPrice": <número ou null>, "maxPrice": <número ou null>, "sort": "<valor ou null>", "place": "<nome ou null>"}`;

// Turns a photo into a catalogue search for similar listings.
const SEARCH_IMAGE_PROMPT = `O utilizador quer encontrar anúncios SEMELHANTES a este, no Nhonga (mercado de Moçambique), a partir de uma foto.

Regras:
- Identifica o produto ou serviço principal na imagem.
- "query": palavras-chave curtas para o encontrar (tipo de artigo + 1 a 2 detalhes visíveis como cor, marca ou modelo se forem claros). NÃO inventes marca/modelo se não tiveres a certeza.
- "category": escolhe uma destas se encaixar, senão null: ${CATEGORY_SLUGS.join(', ')}.

Responde SÓ com JSON válido: {"query": "…", "category": "<slug ou null>"}`;

@Injectable()
export class AssistantService implements OnModuleInit {
  private readonly log = new Logger('Assistant');
  private readonly provider: AssistantProvider | null;
  private readonly limiter: RateLimiter;
  private readonly monthlyTokenCap: number;
  private monthKey = AssistantService.monthKey();
  private monthTokens = 0;

  constructor(
    config: ConfigService<AppConfig, true>,
    // AUD-65: the month's total lives in the database, so a deploy or a second
    // task does not start the ceiling from zero.
    @Optional() @Inject(DB) private readonly db: Db | null = null,
  ) {
    const key = config.get('assistantApiKey', { infer: true });
    const model = config.get('assistantModel', { infer: true });
    this.provider = key ? new AnthropicProvider(key, model) : null;
    this.limiter = new RateLimiter(config.get('assistantRatePerMin', { infer: true }));
    this.monthlyTokenCap = config.get('assistantMonthlyTokenCap', { infer: true });
  }

  async onModuleInit(): Promise<void> {
    await this.addUsage(0);
  }

  get configured(): boolean {
    return this.provider !== null;
  }

  async chat(messages: readonly ChatMessage[], clientId = 'anon'): Promise<ChatReply> {
    if (!this.limiter.allow(clientId)) {
      throw new AssistantError(
        'Demasiados pedidos. Aguarde um pouco e tente de novo.',
        'rate_limited',
      );
    }
    this.validate(messages);

    if (!this.provider) {
      return {
        reply:
          'O assistente ainda não está disponível. Entretanto, consulte a página Ajuda ou fale connosco pelo WhatsApp.',
        configured: false,
      };
    }

    if (this.overMonthlyCap()) {
      this.log.warn(`Monthly token cap (${this.monthlyTokenCap}) reached; serving capacity notice`);
      return {
        reply:
          'O assistente está muito ocupado neste momento. Tente mais tarde ou consulte a página de Ajuda (/ajuda).',
        configured: true,
      };
    }

    try {
      const { text, usage } = await this.provider.complete(SYSTEM_PROMPT, messages);
      this.record(usage.inputTokens, usage.outputTokens);
      return {
        reply:
          plainReply(text) ||
          'Desculpe, não consegui responder agora. Tente reformular a pergunta.',
        configured: true,
      };
    } catch (e) {
      // A provider outage (e.g. no credit) shouldn't 502 the chat — serve a
      // calm notice and point to Help, like the over-capacity path.
      this.log.warn(`chat upstream error: ${e instanceof Error ? e.message : e}`);
      return {
        reply:
          'O assistente está indisponível neste momento. Tente mais tarde, consulte a página de Ajuda (/ajuda) ou contacte o vendedor.',
        configured: true,
      };
    }
  }

  /** AI-assisted posting (D): draft a title + description from the seller's notes. */
  async draftListing(
    input: { category?: string; details: string },
    clientId = 'anon',
  ): Promise<ListingDraft> {
    if (!this.limiter.allow(clientId)) {
      throw new AssistantError(
        'Demasiados pedidos. Aguarde um pouco e tente de novo.',
        'rate_limited',
      );
    }
    const details = (input.details ?? '').trim();
    if (details.length < 3) {
      throw new AssistantError('Descreva o artigo em poucas palavras.', 'invalid_input');
    }
    if (details.length > MAX_CONTENT) {
      throw new AssistantError(`too long (max ${MAX_CONTENT} chars)`, 'invalid_input');
    }
    if (!this.provider) return { title: '', description: '', configured: false };
    if (this.overMonthlyCap()) {
      throw new AssistantError('O assistente está muito ocupado. Tente mais tarde.', 'upstream');
    }

    const category = (input.category ?? '').trim() || 'geral';
    const user = `Categoria: ${category}\nNotas do vendedor: ${details}`;
    try {
      const { text, usage } = await this.provider.complete(LISTING_PROMPT, [
        { role: 'user', content: user },
      ]);
      this.record(usage.inputTokens, usage.outputTokens);
      return { ...parseDraft(text), configured: true };
    } catch (e) {
      // Degrade gracefully: if the provider is unreachable (e.g. no credit),
      // report the assistant as unavailable so the seller just fills the form
      // manually, instead of failing the request with a 502.
      this.log.warn(`draftListing upstream error: ${e instanceof Error ? e.message : e}`);
      return { title: '', description: '', configured: false };
    }
  }

  /** AI-assisted posting from a PHOTO (vision): draft title + description +
   *  a suggested category from the item's image, plus any seller notes. */
  async draftListingFromPhoto(
    input: { image: { mediaType: string; dataBase64: string }; notes?: string },
    clientId = 'anon',
  ): Promise<ListingDraft> {
    if (!this.limiter.allow(clientId)) {
      throw new AssistantError(
        'Demasiados pedidos. Aguarde um pouco e tente de novo.',
        'rate_limited',
      );
    }
    const { mediaType, dataBase64 } = input.image;
    if (!/^image\/(jpeg|png|webp|gif)$/.test(mediaType) || !dataBase64) {
      throw new AssistantError('Imagem inválida (use JPEG, PNG, WEBP ou GIF).', 'invalid_input');
    }
    // ~7MB of base64 ≈ 5MB image — Claude's per-image ceiling.
    if (dataBase64.length > 7_000_000) {
      throw new AssistantError('Imagem demasiado grande.', 'invalid_input');
    }
    const notes = (input.notes ?? '').trim().slice(0, MAX_CONTENT);
    if (!this.provider) return { title: '', description: '', configured: false };
    if (this.overMonthlyCap()) {
      throw new AssistantError('O assistente está muito ocupado. Tente mais tarde.', 'upstream');
    }

    const text = notes
      ? `Cria o anúncio a partir desta foto. Notas do vendedor: ${notes}`
      : 'Cria o anúncio a partir desta foto.';
    try {
      const { text: out, usage } = await this.provider.completeVision(PHOTO_PROMPT, text, {
        mediaType,
        dataBase64,
      });
      this.record(usage.inputTokens, usage.outputTokens);
      const draft = parseDraft(out);
      const category =
        draft.category && (CATEGORY_SLUGS as readonly string[]).includes(draft.category)
          ? draft.category
          : undefined;
      return {
        title: draft.title,
        description: draft.description,
        ...(category ? { category } : {}),
        configured: true,
      };
    } catch (e) {
      this.log.warn(`draftListingFromPhoto upstream error: ${e instanceof Error ? e.message : e}`);
      return { title: '', description: '', configured: false };
    }
  }

  /** AI search: turn a spoken phrase OR a photo into a catalogue query +
   *  category, to drive /pesquisa. Exactly one of text/image is used. */
  async searchQuery(
    input: { text?: string; image?: { mediaType: string; dataBase64: string } },
    clientId = 'anon',
  ): Promise<SearchQueryResult> {
    if (!this.limiter.allow(clientId)) {
      throw new AssistantError(
        'Demasiados pedidos. Aguarde um pouco e tente de novo.',
        'rate_limited',
      );
    }
    const text = (input.text ?? '').trim().slice(0, MAX_CONTENT);
    const image = input.image;
    if (!text && !image) {
      throw new AssistantError('Diga ou mostre o que procura.', 'invalid_input');
    }
    if (image) {
      if (!/^image\/(jpeg|png|webp|gif)$/.test(image.mediaType) || !image.dataBase64) {
        throw new AssistantError('Imagem inválida (use JPEG, PNG, WEBP ou GIF).', 'invalid_input');
      }
      if (image.dataBase64.length > 7_000_000) {
        throw new AssistantError('Imagem demasiado grande.', 'invalid_input');
      }
    }
    if (!this.provider) return { query: '', configured: false };
    if (this.overMonthlyCap()) {
      throw new AssistantError('O assistente está muito ocupado. Tente mais tarde.', 'upstream');
    }

    try {
      const { text: out, usage } = image
        ? await this.provider.completeVision(
            SEARCH_IMAGE_PROMPT,
            text ? `Contexto do utilizador: ${text}` : 'Encontra anúncios semelhantes.',
            image,
          )
        : await this.provider.complete(SEARCH_TEXT_PROMPT, [{ role: 'user', content: text }]);
      this.record(usage.inputTokens, usage.outputTokens);
      const parsed = parseSearch(out);
      const category =
        parsed.category && (CATEGORY_SLUGS as readonly string[]).includes(parsed.category)
          ? parsed.category
          : undefined;
      return {
        query: parsed.query,
        ...(category ? { category } : {}),
        ...(parsed.province ? { province: parsed.province } : {}),
        ...(parsed.minPriceCents !== undefined ? { minPriceCents: parsed.minPriceCents } : {}),
        ...(parsed.maxPriceCents !== undefined ? { maxPriceCents: parsed.maxPriceCents } : {}),
        ...(parsed.sort ? { sort: parsed.sort } : {}),
        ...(parsed.place ? { place: parsed.place } : {}),
        configured: true,
      };
    } catch (e) {
      // Degrade gracefully — the caller falls back to the raw text as the query.
      this.log.warn(`searchQuery upstream error: ${e instanceof Error ? e.message : e}`);
      return { query: text, configured: false };
    }
  }

  /**
   * One JSON judgement for moderation (AI-09): the system prompt carries the
   * rules, `text` the case, `image` an optional photo. Null when the AI is not
   * connected, over its monthly cap, slow (`timeoutMs`) or failing; callers
   * then rely on the rules alone and never block on it.
   */
  async judge(
    system: string,
    text: string,
    opts: { image?: ImageInput; timeoutMs?: number } = {},
  ): Promise<string | null> {
    if (!this.provider || this.overMonthlyCap()) return null;
    const provider = this.provider;
    const call = opts.image
      ? provider.completeVision(system, text, opts.image)
      : provider.complete(system, [{ role: 'user', content: text }]);
    let timer: NodeJS.Timeout | undefined;
    try {
      const res = await Promise.race([
        call,
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), opts.timeoutMs ?? 8000);
        }),
      ]);
      if (!res) {
        this.log.warn('judge timed out');
        return null;
      }
      this.record(res.usage.inputTokens, res.usage.outputTokens);
      return res.text;
    } catch (e) {
      this.log.warn(`judge upstream error: ${e instanceof Error ? e.message : e}`);
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private overMonthlyCap(): boolean {
    if (this.monthlyTokenCap <= 0) return false;
    this.rollMonth();
    return this.monthTokens >= this.monthlyTokenCap;
  }

  /** Log usage + a rough cost estimate, and accrue the monthly total. */
  private record(inputTokens: number, outputTokens: number): void {
    this.rollMonth();
    this.monthTokens += inputTokens + outputTokens;
    void this.addUsage(inputTokens + outputTokens);
    const costUsd = (inputTokens * USD_PER_M_INPUT + outputTokens * USD_PER_M_OUTPUT) / 1_000_000;
    this.log.log(
      `usage in=${inputTokens} out=${outputTokens} ~$${costUsd.toFixed(4)} monthTotal=${this.monthTokens}`,
    );
  }

  /** Adds to the month's shared total and takes in what other tasks spent. */
  private async addUsage(tokens: number): Promise<void> {
    if (!this.db || !this.provider) return;
    const month = this.monthKey;
    try {
      const rows = (await this.db.execute(sql`
        insert into ai_usage_month (month, tokens) values (${month}, ${tokens})
        on conflict (month) do update set tokens = ai_usage_month.tokens + excluded.tokens
        returning tokens`)) as unknown as Array<{ tokens: string | number }>;
      if (month === this.monthKey) {
        this.monthTokens = Math.max(this.monthTokens, Number(rows[0]?.tokens ?? 0));
      }
    } catch (e) {
      // The count in memory still holds the line for this task.
      this.log.warn(`ai usage not saved: ${e instanceof Error ? e.message : e}`);
    }
  }

  private rollMonth(): void {
    const key = AssistantService.monthKey();
    if (key !== this.monthKey) {
      this.monthKey = key;
      this.monthTokens = 0;
    }
  }

  private static monthKey(): string {
    const d = new Date();
    return `${d.getUTCFullYear()}-${d.getUTCMonth()}`;
  }

  private validate(messages: readonly ChatMessage[]): void {
    if (!Array.isArray(messages) || messages.length === 0) {
      throw new AssistantError('O pedido ao assistente não é válido.', 'invalid_input');
    }
    if (messages.length > MAX_MESSAGES) {
      throw new AssistantError(`too many messages (max ${MAX_MESSAGES})`, 'invalid_input');
    }
    for (const m of messages) {
      if (m.role !== 'user' && m.role !== 'assistant') {
        throw new AssistantError('O pedido ao assistente não é válido.', 'invalid_input');
      }
      if (typeof m.content !== 'string' || m.content.trim() === '') {
        throw new AssistantError('Escreva a mensagem antes de enviar.', 'invalid_input');
      }
      if (m.content.length > MAX_CONTENT) {
        throw new AssistantError(`message too long (max ${MAX_CONTENT} chars)`, 'invalid_input');
      }
    }
    if (messages[messages.length - 1]!.role !== 'user') {
      throw new AssistantError('O pedido ao assistente não é válido.', 'invalid_input');
    }
  }
}

export interface ParsedSearch {
  query: string;
  category?: string;
  province?: string;
  minPriceCents?: number;
  maxPriceCents?: number;
  sort?: string;
  /** A town or district named in the request, as written by the model. */
  place?: string;
}

/** A price in meticais from the model, as cents; undefined unless it is a
 *  sensible positive number. */
function priceCents(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  if (!Number.isFinite(n) || n <= 0 || n > 10_000_000_000) return undefined;
  return Math.round(n) * 100;
}

/** Parse the model's reply into a query and filters. JSON first; anything that
 *  is not on the known lists is dropped. Falls back to treating the whole reply
 *  as the query. */
export function parseSearch(text: string): ParsedSearch {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/, '')
    .trim();
  try {
    const obj = JSON.parse(cleaned) as Record<string, unknown>;
    const query = typeof obj['query'] === 'string' ? obj['query'].trim().slice(0, 100) : '';
    const category =
      typeof obj['category'] === 'string' && obj['category'].trim()
        ? obj['category'].trim()
        : undefined;
    const prov = typeof obj['province'] === 'string' ? obj['province'].trim().toUpperCase() : '';
    const province = (PROVINCE_CODES as readonly string[]).includes(prov) ? prov : undefined;
    let min = priceCents(obj['minPrice']);
    let max = priceCents(obj['maxPrice']);
    if (min !== undefined && max !== undefined && min > max) [min, max] = [max, min];
    const sortRaw = typeof obj['sort'] === 'string' ? obj['sort'].trim() : '';
    const sort = (SEARCH_SORTS as readonly string[]).includes(sortRaw) ? sortRaw : undefined;
    const placeRaw =
      typeof obj['place'] === 'string' ? obj['place'].replace(/\s+/g, ' ').trim() : '';
    const place = placeRaw && placeRaw.length <= 60 ? placeRaw : undefined;
    // A request can be filters only ("o mais barato em Tete"): keep it.
    if (query || category || province || place || min !== undefined || max !== undefined) {
      return {
        query,
        ...(category ? { category } : {}),
        ...(province ? { province } : {}),
        ...(min !== undefined ? { minPriceCents: min } : {}),
        ...(max !== undefined ? { maxPriceCents: max } : {}),
        ...(sort ? { sort } : {}),
        ...(place ? { place } : {}),
      };
    }
  } catch {
    /* not JSON — use the raw text as the query */
  }
  return { query: cleaned.replace(/[\r\n]+/g, ' ').slice(0, 100) };
}

/** Parse the model's reply into {title, description}. Prefers strict JSON, with
 *  a plain-text fallback so a non-JSON reply still fills something useful. */
function parseDraft(text: string): { title: string; description: string; category?: string } {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/, '')
    .trim();
  try {
    const obj = JSON.parse(cleaned) as {
      title?: unknown;
      description?: unknown;
      category?: unknown;
    };
    const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 80) : '';
    const description =
      typeof obj.description === 'string' ? obj.description.trim().slice(0, 1200) : '';
    const category =
      typeof obj.category === 'string' && obj.category.trim() ? obj.category.trim() : undefined;
    if (title || description) return { title, description, ...(category ? { category } : {}) };
  } catch {
    /* not JSON — fall back to plain text */
  }
  const lines = text
    .trim()
    .split('\n')
    .filter((l) => l.trim() !== '');
  return {
    title: (lines[0] ?? '').slice(0, 80),
    description: (lines.slice(1).join(' ') || (lines[0] ?? '')).slice(0, 1200),
  };
}
