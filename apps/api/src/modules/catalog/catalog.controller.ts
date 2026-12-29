import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Optional,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CatalogService } from './catalog.service.js';
import { MAX_LIST_IDS } from './catalog.types.js';
import type { PriceCheck, PriceHint } from './price-hint.js';
import { ModerationService, type ListingAlert } from './moderation.service.js';
import { AiModerationService } from '../moderation/ai-moderation.service.js';
import type {
  AttributeFilter,
  CategoryAttributeDto,
  Lang,
  ProductDetail,
  ProductFilters,
  ProductListResponse,
  SortKey,
} from './catalog.types.js';
import {
  ContactReveal,
  ListingEvent,
  ListingImport,
  ListingInput,
  ListingReport,
  ListingStatus,
} from '@nhonga/shared';
import { ZodBody } from '../../common/zod-body.js';
import {
  ContactOut,
  ListingCreatedOut,
  ListingImportOut,
  PriceHintOut,
  ProductListOut,
} from '@nhonga/shared';
import { Returns } from '../../common/returns.js';
import { AdminOnly, RequireSession } from '../../common/access.guard.js';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const SORTS: readonly SortKey[] = ['relevance', 'price_asc', 'price_desc', 'rating', 'newest'];

interface CreateListingBody {
  title?: unknown;
  category?: unknown;
  description?: unknown;
  priceCents?: unknown;
  stock?: unknown;
  photos?: unknown;
  shopName?: unknown;
  districtId?: unknown;
  attributes?: unknown;
}

/** Public catalogue browse. No auth (security: [] in the contract). */
@Controller('catalog')
export class CatalogController {
  constructor(
    private readonly catalog: CatalogService,
    private readonly moderation: ModerationService,
    @Optional()
    @Inject(AiModerationService)
    private readonly aiModeration?: AiModerationService | null,
  ) {}

  /** Team: listings to look at — reported, suspiciously cheap, or from a
   *  shop sharing its number with others (GROW-03). */
  @AdminOnly('support')
  @Get('admin/alerts')
  async alerts(): Promise<{ items: ListingAlert[] }> {
    return { items: await this.moderation.alerts() };
  }

  /** Team: take a listing off the site. */
  @AdminOnly('support')
  @Post('admin/products/:slug/suspend')
  @HttpCode(200)
  suspend(@Param('slug') slug: string): Promise<{ slug: string; status: 'suspended' }> {
    return this.moderation.suspend(slug);
  }

  /** Team: nothing wrong with this listing; clear its alerts. */
  @AdminOnly('support')
  @Post('admin/products/:slug/dismiss')
  @HttpCode(200)
  dismiss(@Param('slug') slug: string): Promise<{ slug: string }> {
    return this.moderation.dismiss(slug);
  }

  @Returns(ProductListOut)
  @Get('products')
  async list(
    @Headers('accept-language') acceptLanguage: string | undefined,
    @Query('q') q?: string,
    @Query('category') category?: string,
    @Query('vendor') vendor?: string,
    @Query('province') province?: string,
    @Query('district') district?: string,
    @Query('minPrice') minPrice?: string,
    @Query('maxPrice') maxPrice?: string,
    @Query('inStock') inStock?: string,
    @Query('sort') sort?: string,
    @Query('limit') limit?: string,
    @Query('attributes') attributes?: string,
    @Query('cursor') cursor?: string,
    @Query('ids') ids?: string,
  ): Promise<ProductListResponse> {
    if (ids !== undefined) {
      // Somebody's own favourites: never kept in the shared cache (AUD-67).
      const wanted = [...new Set(ids.split(','))].filter((x) => UUID.test(x));
      return this.catalog.listProducts(langOf(acceptLanguage), {
        ids: wanted.slice(-MAX_LIST_IDS),
      });
    }
    const min = intOrUndef(minPrice);
    const max = intOrUndef(maxPrice);
    const lim = intOrUndef(limit);
    const s2 = sort && (SORTS as readonly string[]).includes(sort) ? (sort as SortKey) : undefined;
    const attrs = parseAttributes(attributes);
    const filters: ProductFilters = {
      ...(q ? { q } : {}),
      ...(category ? { categorySlug: category } : {}),
      ...(vendor ? { vendorSlug: vendor } : {}),
      ...(province ? { province } : {}),
      ...(district ? { district } : {}),
      ...(min !== undefined ? { minPriceCents: min } : {}),
      ...(max !== undefined ? { maxPriceCents: max } : {}),
      ...(inStock === 'true' ? { inStockOnly: true } : {}),
      ...(attrs ? { attributes: attrs } : {}),
      ...(s2 !== undefined ? { sort: s2 } : {}),
      ...(lim !== undefined ? { limit: lim } : {}),
      ...(cursor ? { cursor } : {}),
    };
    return this.catalog.listProductsCached(langOf(acceptLanguage), filters);
  }

  /** Live marketplace totals for the home social-proof strip. */
  @Get('stats')
  stats(): Promise<{ listings: number; vendors: number; verifiedVendors: number }> {
    return this.catalog.homeStatsCached();
  }

  /** Address and last change of every active listing, for the site map (SEO-01). */
  @Get('sitemap')
  @Header('cache-control', 'public, max-age=3600')
  sitemap(): Promise<{ slug: string; shop: string; updatedAt: string }[]> {
    return this.catalog.sitemapEntries();
  }

  /** What similar listings ask, for the publish form (GROW-06). */
  @Returns(PriceHintOut)
  @Get('price-hint')
  @Header('cache-control', 'public, max-age=300')
  async priceHint(
    @Query('category') category?: string,
    @Query('title') title?: string,
  ): Promise<{ hint: PriceHint | null }> {
    const cat = (category ?? '').trim().slice(0, 64);
    const words = (title ?? '').trim().slice(0, 140);
    if (!/^[a-z0-9-]+$/.test(cat) || words.length < 3) return { hint: null };
    return { hint: await this.catalog.priceHint(cat, words) };
  }

  /** Provinces for the location search picker. */
  @Get('provinces')
  provinces(): Promise<ReadonlyArray<{ code: string; name: string }>> {
    return this.catalog.provinces();
  }

  /** Districts (grouped by province client-side) for the location drill-down. */
  @Get('districts')
  districts(): Promise<ReadonlyArray<{ id: string; name: string; province: string }>> {
    return this.catalog.districts();
  }

  /** A shop's catalogue from a spreadsheet (GROW-07): up to 100 rows, each
   *  published with the form's checks; the answer reports every row. */
  @Returns(ListingImportOut)
  @RequireSession()
  @Post('products/import')
  @HttpCode(200)
  importListings(
    @Body(new ZodBody(ListingImport))
    body: {
      rows: Array<{
        title: string;
        category: string;
        description?: string;
        priceCents: number;
        districtId?: string;
        attributes?: Record<string, string>;
      }>;
    },
    @Headers('authorization') authz?: string,
  ): ReturnType<CatalogService['importListings']> {
    const token = authz?.startsWith('Bearer ') ? authz.slice(7).trim() : null;
    return this.catalog.importListings(body.rows, token);
  }

  /** Create a listing ("Publicar"). Needs a session; 10 per shop per day. */
  @Returns(ListingCreatedOut)
  @RequireSession()
  @Post('products')
  @HttpCode(201)
  create(
    @Body(new ZodBody(ListingInput)) body: CreateListingBody,
    @Headers('authorization') authz?: string,
  ): Promise<{ id: string; slug: string; status: string }> {
    const str = (v: unknown): string => (typeof v === 'string' ? v : '');
    const num = (v: unknown): number =>
      typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
    const photos = Array.isArray(body.photos)
      ? body.photos.filter((p): p is string => typeof p === 'string')
      : [];
    const token = authz?.startsWith('Bearer ') ? authz.slice(7).trim() : null;
    return this.catalog.createListing(
      {
        title: str(body.title),
        categorySlug: str(body.category),
        description: str(body.description),
        priceCents: num(body.priceCents),
        stock: num(body.stock),
        photos,
        ...(str(body.shopName) ? { shopName: str(body.shopName) } : {}),
        ...(str(body.districtId) ? { districtId: str(body.districtId) } : {}),
        ...(body.attributes &&
        typeof body.attributes === 'object' &&
        !Array.isArray(body.attributes)
          ? { attributes: body.attributes as Record<string, string> }
          : {}),
      },
      token,
    );
  }

  /** The signed-in seller's shop (name + slug), or null — drives first-time
   *  seller onboarding on the new-listing form. */
  @RequireSession()
  @Get('mine/shop')
  myShop(
    @Headers('authorization') authz?: string,
  ): Promise<{ slug: string; displayName: string } | null> {
    return this.catalog.myShop(bearer(authz));
  }

  /** The signed-in seller's own listings, for the "A minha loja" panel. */
  @RequireSession()
  @Get('mine/products')
  mineProducts(
    @Headers('accept-language') acceptLanguage?: string,
    @Headers('authorization') authz?: string,
  ): Promise<unknown> {
    return this.catalog.mineProducts(bearer(authz), langOf(acceptLanguage));
  }

  /** Edit one of the seller's own listings. */
  @RequireSession()
  @Patch('products/:id')
  update(
    @Param('id') id: string,
    @Body(new ZodBody(ListingInput)) body: CreateListingBody,
    @Headers('authorization') authz?: string,
  ): Promise<{ slug: string }> {
    const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
    const numOrUndef = (v: unknown): number | undefined =>
      v === undefined || v === null || v === ''
        ? undefined
        : Number.isFinite(Number(v))
          ? Number(v)
          : undefined;
    const photos = Array.isArray(body.photos)
      ? body.photos.filter((p): p is string => typeof p === 'string')
      : undefined;
    return this.catalog.updateListing(
      id,
      {
        ...(str(body.title) !== undefined ? { title: str(body.title)! } : {}),
        ...(str(body.category) ? { categorySlug: str(body.category)! } : {}),
        ...(str(body.description) !== undefined ? { description: str(body.description)! } : {}),
        ...(numOrUndef(body.priceCents) !== undefined
          ? { priceCents: numOrUndef(body.priceCents)! }
          : {}),
        ...(numOrUndef(body.stock) !== undefined ? { stock: numOrUndef(body.stock)! } : {}),
        ...(photos ? { photos } : {}),
      },
      bearer(authz),
    );
  }

  /** Remove (archive) one of the seller's own listings. */
  @RequireSession()
  @Delete('products/:id')
  remove(@Param('id') id: string, @Headers('authorization') authz?: string): Promise<{ ok: true }> {
    return this.catalog.archiveListing(id, bearer(authz));
  }

  /** Change a listing's status: active / sold / archived (seller only). */
  @RequireSession()
  @Patch('products/:id/status')
  setStatus(
    @Param('id') id: string,
    @Body(new ZodBody(ListingStatus)) body: { status?: unknown },
    @Headers('authorization') authz?: string,
  ): Promise<{ ok: true; status: string }> {
    const status = body.status;
    if (status !== 'active' && status !== 'sold' && status !== 'archived') {
      throw new BadRequestException({ message: 'O estado tem de ser active, sold ou archived.' });
    }
    return this.catalog.setListingStatus(id, status, bearer(authz));
  }

  /** Public shop detail (header, trust, contact, stats). */
  @Get('shops/:slug')
  shop(@Param('slug') slug: string): Promise<unknown> {
    return this.catalog.getShop(slug);
  }

  /** Title suggestions for the search autocomplete. */
  @Get('suggest')
  suggest(
    @Query('q') q?: string,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<{ slug: string; title: string }[]> {
    return this.catalog.suggestCached(q ?? '', langOf(acceptLanguage));
  }

  /** Filterable attributes for a category (drives the per-category filter UI). */
  @Get('categories/:slug/attributes')
  categoryAttributes(
    @Param('slug') slug: string,
    @Headers('accept-language') acceptLanguage: string | undefined,
    @Query('form') form?: string,
  ): Promise<CategoryAttributeDto[]> {
    return this.catalog.categoryAttributes(slug, langOf(acceptLanguage), form === '1');
  }

  /** This price beside similar listings, or null when there are too few (TRUST-02). */
  @Get('products/:slug/price-check')
  @Header('cache-control', 'public, max-age=300')
  async priceCheck(@Param('slug') slug: string): Promise<{ check: PriceCheck | null }> {
    return { check: await this.catalog.priceCheck(slug) };
  }

  @Get('products/:idOrSlug')
  async detail(
    @Param('idOrSlug') idOrSlug: string,
    @Headers('accept-language') acceptLanguage: string | undefined,
  ): Promise<ProductDetail> {
    return this.catalog.getProduct(idOrSlug, langOf(acceptLanguage));
  }

  /** Record an engagement event (contact / share / view) on a listing. */
  @Post('products/:idOrSlug/events')
  @HttpCode(204)
  async event(
    @Param('idOrSlug') idOrSlug: string,
    @Body(new ZodBody(ListingEvent)) body: { type?: unknown },
  ): Promise<void> {
    const type = body.type;
    if (type !== 'contact' && type !== 'share' && type !== 'view') {
      throw new BadRequestException({ message: 'O tipo tem de ser contact, share ou view.' });
    }
    await this.catalog.recordEvent(idOrSlug, type);
  }

  /** The seller's numbers, on request (PRIV-01). Rate limited per client. */
  @Returns(ContactOut)
  @Post('contacts')
  @HttpCode(200)
  contact(
    @Body(new ZodBody(ContactReveal)) body: { productSlug?: string; vendorSlug?: string },
  ): Promise<{ whatsapp: string | null; phone: string | null }> {
    return this.catalog.revealContact(body);
  }

  /** File a trust-&-safety report against a listing (anonymous). */
  @Post('products/:idOrSlug/reports')
  @HttpCode(201)
  async report(
    @Param('idOrSlug') idOrSlug: string,
    @Body(new ZodBody(ListingReport)) body: { reason?: unknown; note?: unknown },
  ): Promise<{ id: string }> {
    const reason = typeof body.reason === 'string' ? body.reason : '';
    const note = typeof body.note === 'string' ? body.note : undefined;
    const out = await this.catalog.createReport(idOrSlug, {
      reason,
      ...(note !== undefined ? { note } : {}),
    });
    // AI-09: the AI suggests what the team should do; never delays the reply.
    void this.aiModeration?.onListingReport(idOrSlug);
    return out;
  }
}

/** Parse the `attributes` query param: a JSON map of {key: "value"} (exact) or
 *  {key: {min,max}} (numeric range). Malformed input is ignored, not fatal. */
function parseAttributes(raw: string | undefined): Record<string, AttributeFilter> | undefined {
  if (!raw) return undefined;
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof obj !== 'object' || obj === null) return undefined;
  const out: Record<string, AttributeFilter> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (typeof v === 'string') {
      if (v.trim() !== '') out[k] = v;
    } else if (typeof v === 'object' && v !== null) {
      const range = v as { min?: unknown; max?: unknown };
      const f: { min?: number; max?: number } = {};
      if (typeof range.min === 'number' && Number.isFinite(range.min)) f.min = range.min;
      if (typeof range.max === 'number' && Number.isFinite(range.max)) f.max = range.max;
      if (f.min !== undefined || f.max !== undefined) out[k] = f;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function bearer(authz: string | undefined): string | null {
  return authz?.startsWith('Bearer ') ? authz.slice(7).trim() : null;
}

function intOrUndef(v: string | undefined): number | undefined {
  if (v === undefined || v.trim() === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined;
}

/** Portuguese-first: anything not explicitly English is served pt. */
function langOf(header: string | undefined): Lang {
  return header?.toLowerCase().startsWith('en') ? 'en' : 'pt';
}
