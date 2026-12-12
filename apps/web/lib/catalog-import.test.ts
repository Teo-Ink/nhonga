import { describe, expect, it } from 'vitest';
import { TEMPLATE_CSV, categorySlug, checkTable, parseTable, priceCents } from './catalog-import';

describe('catalogue import (GROW-07)', () => {
  it('reads rows pasted from Excel (tabs) and CSV with quotes', () => {
    expect(parseTable('a\tb\n1\t2\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseTable('a;b\n"x; y";"diz ""olá"""\n')).toEqual([
      ['a', 'b'],
      ['x; y', 'diz "olá"'],
    ]);
    expect(parseTable('a,b\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('understands the ways prices are written here', () => {
    expect(priceCents('1.450.000')).toBe(145_000_000);
    expect(priceCents('1 450 000 MT')).toBe(145_000_000);
    expect(priceCents('18500')).toBe(1_850_000);
    expect(priceCents('12.500,50')).toBe(1_250_050);
    expect(priceCents('1450000,00')).toBe(145_000_000);
    expect(priceCents('barato')).toBeNull();
    expect(priceCents('')).toBeNull();
  });

  it('matches category names with or without accents', () => {
    expect(categorySlug('Telemóveis')).toBe('telemoveis');
    expect(categorySlug('Eletrónica')).toBe('electronica');
    expect(categorySlug('Casa e Cozinha')).toBe('casa');
    expect(categorySlug('carros')).toBe('viaturas');
    expect(categorySlug('brinquedos')).toBeNull();
  });

  it('checks the template without errors', () => {
    const { rows, problem } = checkTable(TEMPLATE_CSV);
    expect(problem).toBeNull();
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.errors.length === 0)).toBe(true);
    expect(rows[0]!.row).toMatchObject({
      category: 'casa',
      priceCents: 1_850_000,
      attributes: { Estado: 'Novo' },
    });
    expect(rows[2]!.row).toMatchObject({ priceCents: 0, attributes: { Preço: 'A combinar' } });
  });

  it('says what is wrong, row by row', () => {
    const { rows } = checkTable('Título\tCategoria\tPreço\nTV\tBrinquedos\tbarato');
    expect(rows[0]!.line).toBe(2);
    expect(rows[0]!.errors).toHaveLength(3);
    expect(checkTable('Nome\tPreço\nX\t1').problem).toMatch(/Categoria/);
  });
});
