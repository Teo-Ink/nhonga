// Editing one of my listings in the app: what the form starts with, and what
// is sent back. The API wants the title, the category and the price on every
// edit; photos kept from before travel as their stored address, new ones as
// data URLs (packages/shared ListingInput).
import { groupThousands, needsPhotos, parsePrice } from './listing-form';
import { t } from './i18n';

export interface EditForm {
  title: string;
  description: string;
  /** As typed, with thousands dots: "350.000". Empty = "A combinar" / free. */
  price: string;
  photos: string[];
}

/** A stored photo the API accepts back as it is. */
export function isStoredPhoto(url: string): boolean {
  return /^(\/api\/media\/|https:\/\/)/.test(url);
}

export function formFrom(product: {
  title: string;
  description: string | null;
  priceCents: number;
  images: readonly { url: string }[];
}): EditForm {
  const mt = Math.round(product.priceCents / 100);
  return {
    title: product.title,
    description: product.description ?? '',
    price: mt > 0 ? groupThousands(String(mt)) : '',
    photos: product.images.map((i) => i.url).filter(isStoredPhoto),
  };
}

export type EditCheck =
  | {
      ok: true;
      edit: {
        title: string;
        category: string;
        description: string;
        priceCents: number;
        photos: string[];
      };
    }
  | { ok: false; problem: string };

export function checkEdit(form: EditForm, category: string): EditCheck {
  const title = form.title.trim();
  if (title.length < 3) return { ok: false, problem: t('O título precisa de 3 letras ou mais.') };
  const mt = form.price.trim() === '' ? 0 : parsePrice(form.price);
  if (!Number.isFinite(mt) || mt < 0) return { ok: false, problem: t('Indique um preço válido.') };
  if (needsPhotos(category) && form.photos.length === 0) {
    return { ok: false, problem: t('Deixe pelo menos uma fotografia.') };
  }
  return {
    ok: true,
    edit: {
      title,
      category,
      description: form.description.trim(),
      priceCents: Math.round(mt * 100),
      photos: form.photos,
    },
  };
}
