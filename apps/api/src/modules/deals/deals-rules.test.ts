import { describe, expect, it } from 'vitest';
import {
  appearanceNotice,
  counterProblem,
  matchDistrict,
  monthKey,
  mtLabel,
  offerProblem,
  pickTop,
  shouldNotify,
  offerSmsText,
} from './deals-rules.js';

const districts = [
  { id: 'd1', name: 'Bilene', province: 'GAZ' },
  { id: 'd2', name: 'Chókwè', province: 'GAZ' },
  { id: 'd3', name: 'Cidade de Xai-Xai', province: 'GAZ' },
  { id: 'd4', name: 'Matola', province: 'MPT' },
];

describe('Modo IA top (AI-08)', () => {
  it('counts months in Mozambique time', () => {
    expect(monthKey(new Date('2026-12-31T21:59:00Z'))).toBe('2026-12');
    expect(monthKey(new Date('2026-12-31T22:00:00Z'))).toBe('2027-01');
  });

  it('finds the district a place names, ignoring accents and case', () => {
    expect(matchDistrict('bilene', districts)?.id).toBe('d1');
    expect(matchDistrict('Chokwe', districts)?.id).toBe('d2');
    expect(matchDistrict('Xai-Xai', districts)?.id).toBe('d3');
    expect(matchDistrict('Pemba', districts)).toBeNull();
    expect(matchDistrict('ab', districts)).toBeNull();
    expect(matchDistrict(undefined, districts)).toBeNull();
  });

  it('keeps the rank, skips sellers that may not appear and varies sellers', () => {
    const ranked = [
      { id: 1, vendorId: 'a' },
      { id: 2, vendorId: 'a' },
      { id: 3, vendorId: 'a' },
      { id: 4, vendorId: 'b' },
      { id: 5, vendorId: 'c' },
      { id: 6, vendorId: 'd' },
      { id: 7, vendorId: 'e' },
      { id: 8, vendorId: 'f' },
    ];
    expect(pickTop(ranked, (v) => v !== 'b').map((r) => r.id)).toEqual([1, 2, 5, 6, 7]);
    expect(pickTop(ranked, () => false)).toEqual([]);
  });

  it('notifies at the first, every tenth, five left and the last of 30', () => {
    const at = Array.from({ length: 30 }, (_, i) => i + 1).filter((n) => shouldNotify(n, 30));
    expect(at).toEqual([1, 10, 20, 25, 30]);
  });

  it('tells the seller how many appearances are left', () => {
    const one = appearanceNotice(1, 3, '200 MT');
    expect(one.title).toBe('A sua loja apareceu no Modo IA (1 de 3 este mês)');
    expect(one.body).toContain('Apareceu 1 vez este mês');
    expect(one.body).toContain('Restam-lhe 2');
    expect(one.body).toContain('200 MT por mês');
    const last = appearanceNotice(3, 3, '200 MT');
    expect(last.title).toBe('Usou as aparições grátis no Modo IA deste mês');
    expect(last.body).toContain('continuam na pesquisa normal');
  });
});

describe('price offers (AI-08)', () => {
  it('accepts an offer below the price, in whole meticais', () => {
    expect(offerProblem(250_000, 300_000)).toBeNull();
    expect(offerProblem(300_000, 300_000)).toMatch(/mais baixa/);
    expect(offerProblem(0, 300_000)).toMatch(/Indique/);
    expect(offerProblem(250_050, 300_000)).toMatch(/sem cêntimos/);
    expect(offerProblem(100, 0)).toMatch(/não tem preço/);
  });

  it('accepts an answer between the offer and the price', () => {
    expect(counterProblem(280_000, 250_000, 300_000)).toBeNull();
    expect(counterProblem(250_000, 250_000, 300_000)).toMatch(/Aceitar/);
    expect(counterProblem(300_000, 250_000, 300_000)).toMatch(/mais baixo/);
  });

  it('writes meticais as people do', () => {
    expect(mtLabel(300_000)).toBe('3 000 MT');
    expect(mtLabel(20_000)).toBe('200 MT');
  });
});

describe('the SMS for a new proposal', () => {
  it('fits one plain message, with the price, the listing and where to answer', () => {
    const sms = offerSmsText(100_000, 'Ténis desportivo «Edição» número 42');
    expect(sms).toBe(
      'Nhonga: proposta de 1 000 MT por "Tenis desportivo Edicao numero 42". Responda: https://nhonga.co.mz/vender/propostas',
    );
    const long = offerSmsText(1_250_000_00, 'Vivenda T4 com piscina e jardim '.repeat(8));
    expect(long.length).toBeLessThanOrEqual(160);
    expect(long).toMatch(/\.\.\."\. Responda: https:\/\/nhonga\.co\.mz\/vender\/propostas$/);
    expect(/^[\x20-\x7e]+$/.test(long)).toBe(true);
  });
});
