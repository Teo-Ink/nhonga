// Loading a shop's catalogue from a spreadsheet (GROW-07).
//
// The seller copies the rows from Excel or Google Sheets (they arrive
// tab-separated) or uploads a CSV. The first row names the columns; the
// order does not matter and Portuguese or English names are understood:
//   título · categoria · preço · descrição · estado
// Each row becomes one listing, checked here first so the seller can fix
// mistakes before anything is published.

export const IMPORT_MAX_ROWS = 100;

export const IMPORT_CATEGORIES: ReadonlyArray<{ slug: string; names: string[] }> = [
  { slug: 'viaturas', names: ['viaturas', 'viatura', 'carros', 'carro', 'veiculos', 'vehicles'] },
  { slug: 'imoveis', names: ['imoveis', 'imovel', 'casas', 'casa para venda', 'property'] },
  { slug: 'servicos', names: ['servicos', 'servico', 'services'] },
  { slug: 'eventos', names: ['eventos', 'evento', 'bilhetes', 'events'] },
  { slug: 'moda', names: ['moda', 'roupa', 'roupas', 'calcado', 'fashion'] },
  {
    slug: 'electronica',
    names: [
      'electronica',
      'eletronica',
      'electrónica',
      'eletrónica',
      'electronics',
      'computadores',
    ],
  },
  { slug: 'telemoveis', names: ['telemoveis', 'telemovel', 'celulares', 'phones', 'smartphones'] },
  {
    slug: 'casa',
    names: ['casa', 'casa e cozinha', 'cozinha', 'moveis', 'mobilia', 'home', 'electrodomesticos'],
  },
  { slug: 'alimentacao', names: ['alimentacao', 'comida', 'alimentos', 'bebidas', 'food'] },
  {
    slug: 'beleza',
    names: [
      'beleza',
      'perfumes e beleza',
      'perfumes',
      'perfume',
      'beleza e saude',
      'saude',
      'cosmeticos',
      'beauty',
    ],
  },
];

export interface ImportRow {
  title: string;
  category: string;
  description?: string;
  priceCents: number;
  attributes?: Record<string, string>;
}

export interface CheckedRow {
  line: number;
  raw: Record<string, string>;
  row: ImportRow | null;
  errors: string[];
}

/** Lowercase, no accents, single spaces. */
export function norm(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

const COLUMNS: Record<string, string[]> = {
  title: ['titulo', 'title', 'nome', 'produto', 'artigo'],
  category: ['categoria', 'category'],
  price: ['preco', 'price', 'valor', 'preco (mt)', 'preco mt'],
  description: ['descricao', 'description', 'detalhes'],
  condition: ['estado', 'condicao', 'condition'],
};

/** Splits text into rows of cells. Tabs (pasted from Excel) win; then ";" or ",". */
export function parseTable(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, '\n');
  const first = lines.split('\n', 1)[0] ?? '';
  const sep = first.includes('\t')
    ? '\t'
    : (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0)
      ? ';'
      : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < lines.length; i++) {
    const c = lines[i]!;
    if (quoted) {
      if (c === '"' && lines[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

/** "1.450.000", "1 450 000 MT", "1450000,00" → cents; null when not a price. */
export function priceCents(raw: string): number | null {
  const s = raw.replace(/mt|mzn|meticais/gi, '').replace(/\s/g, '');
  if (s === '') return null;
  // A comma before two final digits marks centavos ("12.500,50"); dots and
  // spaces group thousands ("1.450.000").
  const m = /^(.*),(\d{2})$/.exec(s);
  const whole = m ? m[1]! : s;
  const frac = m ? m[2]! : '';
  const digits = whole.replace(/[.,]/g, '');
  if (!/^\d{1,11}$/.test(digits)) return null;
  return Number(digits) * 100 + (frac ? Number(frac) : 0);
}

export function categorySlug(raw: string): string | null {
  const n = norm(raw);
  if (!n) return null;
  for (const c of IMPORT_CATEGORIES) {
    if (c.slug === n || c.names.some((x) => norm(x) === n)) return c.slug;
  }
  return null;
}

function condition(raw: string): string | null {
  const n = norm(raw);
  if (!n) return null;
  if (n === 'novo' || n === 'nova' || n === 'new') return 'Novo';
  if (n.includes('como novo') || n === 'like new') return 'Usado como novo';
  if (n.startsWith('usad') || n === 'used') return 'Usado';
  return null;
}

/** Checks every row; the first row must name the columns. */
export function checkTable(text: string): { rows: CheckedRow[]; problem: string | null } {
  const table = parseTable(text);
  if (table.length < 2) {
    return { rows: [], problem: 'Cole a linha dos títulos das colunas e pelo menos um anúncio.' };
  }
  const header = table[0]!.map(norm);
  const col: Record<string, number> = {};
  for (const [key, names] of Object.entries(COLUMNS)) {
    const i = header.findIndex((h) => names.includes(h));
    if (i >= 0) col[key] = i;
  }
  const missing = ['title', 'category', 'price'].filter((k) => col[k] === undefined);
  if (missing.length > 0) {
    return {
      rows: [],
      problem: 'A primeira linha precisa das colunas Título, Categoria e Preço.',
    };
  }
  const body = table.slice(1);
  if (body.length > IMPORT_MAX_ROWS) {
    return { rows: [], problem: `No máximo ${IMPORT_MAX_ROWS} anúncios de cada vez.` };
  }
  const cell = (r: string[], k: string): string =>
    col[k] === undefined ? '' : (r[col[k]!] ?? '').trim();
  const rows = body.map((r, i): CheckedRow => {
    const raw = {
      title: cell(r, 'title'),
      category: cell(r, 'category'),
      price: cell(r, 'price'),
      description: cell(r, 'description'),
      condition: cell(r, 'condition'),
    };
    const errors: string[] = [];
    if (raw.title.length < 3) errors.push('Título demasiado curto.');
    if (raw.title.length > 140) errors.push('Título com mais de 140 letras.');
    const slug = categorySlug(raw.category);
    if (!slug) errors.push(`Categoria «${raw.category || '—'}» desconhecida.`);
    const agree = /combinar|consulta/i.test(raw.price);
    const free = /gr[aá]tis|free/i.test(raw.price);
    const cents = agree || free ? 0 : priceCents(raw.price);
    if (cents === null) errors.push(`Preço «${raw.price || '—'}» não é um número.`);
    if (raw.description.length > 4000) errors.push('Descrição com mais de 4000 letras.');
    const cond = condition(raw.condition);
    const attributes: Record<string, string> = {
      ...(cond ? { Estado: cond } : {}),
      ...(agree ? { Preço: 'A combinar' } : {}),
      ...(free ? { Preço: 'Grátis' } : {}),
    };
    return {
      line: i + 2,
      raw,
      errors,
      row:
        errors.length === 0
          ? {
              title: raw.title,
              category: slug!,
              priceCents: cents!,
              ...(raw.description ? { description: raw.description } : {}),
              ...(Object.keys(attributes).length ? { attributes } : {}),
            }
          : null,
    };
  });
  return { rows, problem: null };
}

/** The example the page offers to download: opens in Excel as it is. */
export const TEMPLATE_CSV =
  'Título;Categoria;Preço;Descrição;Estado\n' +
  'Frigorífico Hisense 200 L;Casa;18500;Duas portas, com garantia de 6 meses;Novo\n' +
  'Samsung Galaxy A15 128 GB;Telemóveis;12500;Com caixa e carregador;Usado como novo\n' +
  'Instalação de ar condicionado;Serviços;A combinar;Maputo e Matola;\n';
