import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { and, eq, ne, sql } from 'drizzle-orm';
import { DB } from '../../db/database.module.js';
import { appUser, district } from '../../db/schema/identity.js';
import { vendor, vendorUser } from '../../db/schema/vendors.js';
import type { Db } from '../../db/types.js';
import { AuthError, AuthService, type AuthUser } from '../auth/auth.service.js';

export interface ShopProfile {
  slug: string;
  displayName: string;
  districtId: string | null;
  districtName: string | null;
  whatsapp: string | null;
  contactPhone: string | null;
  showWhatsapp: boolean;
  showPhone: boolean;
}

export interface UserPatch {
  displayName?: string;
  email?: string;
}
export interface ShopPatch {
  displayName?: string;
  districtId?: string;
  whatsapp?: string;
  contactPhone?: string;
  showWhatsapp?: boolean;
  showPhone?: boolean;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A Mozambican mobile number in any common spelling ("84 123 4567",
 * "+258841234567", "00258 84…") as digits with the country code, the form the
 * shop's contact buttons use. Null when it is not one.
 */
export function mzMobileDigits(raw: string): string | null {
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 9) d = `258${d}`;
  return /^2588[2-7]\d{7}$/.test(d) ? d : null;
}

/** Collapses runs of spaces and removes control characters. */
function cleanName(raw: string): string {
  return raw
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * People edit their own details (ACC-01): the name and e-mail of the account,
 * and, for a seller, the shop's name, place and contact numbers.
 *
 * Not editable here, on purpose: the sign-in number (changing it needs a code
 * sent to the new number) and the shop's address (slug), which links already
 * shared on WhatsApp and Facebook depend on.
 */
@Injectable()
export class ProfileService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly auth: AuthService,
  ) {}

  private async user(token: string | null): Promise<AuthUser> {
    try {
      return await this.auth.me(token);
    } catch (e) {
      if (e instanceof AuthError) throw new UnauthorizedException({ message: 'Inicie sessão.' });
      throw e;
    }
  }

  private async shopOf(userId: string): Promise<{ vendorId: string; role: string } | null> {
    const link = (
      await this.db
        .select({ vendorId: vendorUser.vendorId, role: vendorUser.role })
        .from(vendorUser)
        .where(eq(vendorUser.userId, userId))
        .limit(1)
    )[0];
    return link ?? null;
  }

  private async shopProfile(vendorId: string): Promise<ShopProfile | null> {
    const row = (
      await this.db
        .select({
          slug: vendor.slug,
          displayName: vendor.displayName,
          districtId: vendor.districtId,
          districtName: district.name,
          whatsapp: vendor.whatsapp,
          contactPhone: vendor.contactPhone,
          showWhatsapp: vendor.showWhatsapp,
          showPhone: vendor.showPhone,
        })
        .from(vendor)
        .leftJoin(district, eq(district.id, vendor.districtId))
        .where(eq(vendor.id, vendorId))
        .limit(1)
    )[0];
    return row ?? null;
  }

  async get(token: string | null): Promise<{ user: AuthUser; shop: ShopProfile | null }> {
    const user = await this.user(token);
    const link = await this.shopOf(user.id);
    return { user, shop: link ? await this.shopProfile(link.vendorId) : null };
  }

  async updateUser(token: string | null, patch: UserPatch): Promise<AuthUser> {
    const user = await this.user(token);
    const set: Partial<typeof appUser.$inferInsert> = {};

    if (patch.displayName !== undefined) {
      const name = cleanName(patch.displayName);
      if (name.length < 2) {
        throw new BadRequestException({ message: 'O nome precisa de pelo menos 2 letras.' });
      }
      set.displayName = name.slice(0, 60);
    }

    if (patch.email !== undefined) {
      const email = patch.email.trim().toLowerCase();
      if (email === '') {
        set.email = null;
        set.emailVerifiedAt = null;
      } else {
        if (!EMAIL.test(email)) {
          throw new BadRequestException({ message: 'Esse e-mail não parece válido.' });
        }
        if (email !== (user.email ?? '').toLowerCase()) {
          const taken = await this.db
            .select({ id: appUser.id })
            .from(appUser)
            .where(and(sql`lower(${appUser.email}) = ${email}`, ne(appUser.id, user.id)))
            .limit(1);
          if (taken.length > 0) {
            throw new ConflictException({ message: 'Esse e-mail já está noutra conta.' });
          }
          set.email = email;
          // A new address has not been confirmed by anyone yet.
          set.emailVerifiedAt = null;
        }
      }
    }

    if (Object.keys(set).length > 0) {
      await this.db
        .update(appUser)
        .set({ ...set, updatedAt: new Date() })
        .where(eq(appUser.id, user.id));
    }
    return this.user(token);
  }

  async updateShop(token: string | null, patch: ShopPatch): Promise<ShopProfile> {
    const user = await this.user(token);
    const link = await this.shopOf(user.id);
    if (!link) {
      throw new NotFoundException({
        message: 'Ainda não tem loja. Ela é criada quando publica o primeiro anúncio.',
      });
    }
    if (link.role !== 'owner' && link.role !== 'manager') {
      throw new ForbiddenException({ message: 'Só o dono da loja pode alterar estes dados.' });
    }

    const set: Partial<typeof vendor.$inferInsert> = {};

    if (patch.displayName !== undefined) {
      const name = cleanName(patch.displayName);
      if (name.length < 2) {
        throw new BadRequestException({
          message: 'O nome da loja precisa de pelo menos 2 letras.',
        });
      }
      set.displayName = name.slice(0, 80);
    }

    if (patch.districtId !== undefined) {
      const d = UUID.test(patch.districtId)
        ? (
            await this.db
              .select({ id: district.id })
              .from(district)
              .where(and(eq(district.id, patch.districtId), eq(district.isActive, true)))
              .limit(1)
          )[0]
        : undefined;
      if (!d) throw new BadRequestException({ message: 'Escolha um distrito da lista.' });
      set.districtId = d.id;
    }

    for (const key of ['whatsapp', 'contactPhone'] as const) {
      const raw = patch[key];
      if (raw === undefined) continue;
      if (raw.trim() === '') {
        set[key] = null;
        continue;
      }
      const digits = mzMobileDigits(raw);
      if (!digits) {
        throw new BadRequestException({
          message:
            key === 'whatsapp'
              ? 'O número de WhatsApp não parece um telemóvel de Moçambique (ex.: 84 123 4567).'
              : 'O número de telefone não parece um telemóvel de Moçambique (ex.: 84 123 4567).',
        });
      }
      set[key] = digits;
    }

    if (patch.showWhatsapp !== undefined) set.showWhatsapp = patch.showWhatsapp;
    if (patch.showPhone !== undefined) set.showPhone = patch.showPhone;

    if (Object.keys(set).length > 0) {
      await this.db
        .update(vendor)
        .set({ ...set, updatedAt: new Date() })
        .where(eq(vendor.id, link.vendorId));
    }
    return (await this.shopProfile(link.vendorId))!;
  }
}
