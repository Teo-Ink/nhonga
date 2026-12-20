import { describe, expect, it } from 'vitest';
import { FREE_LIMITS, PRO_PLANS } from '../subscriptions/plans.js';
import { buildSupportPrompt, plainReply } from './knowledge.js';

const prompt = buildSupportPrompt({ phone: '+258 84 000 0000', email: 'apoio@example.test' });

describe('support knowledge', () => {
  it('quotes every Pro plan with its current price', () => {
    for (const p of PRO_PLANS) {
      expect(prompt).toContain(p.namePt);
      const price = Math.round(p.priceCents / 100)
        .toString()
        .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
      expect(prompt).toContain(`${price} MT por 30 dias`);
    }
  });

  it('states the free limits from the product table', () => {
    expect(prompt).toContain(`${FREE_LIMITS.listingLimit} anúncios activos`);
    expect(prompt).toContain(`${FREE_LIMITS.photoLimit} fotos por anúncio`);
  });

  it('carries the contact it was given', () => {
    expect(prompt).toContain('+258 84 000 0000');
    expect(prompt).toContain('apoio@example.test');
  });

  it('no longer describes the product as a demo', () => {
    expect(prompt).not.toMatch(/demonstra/i);
  });

  it('keeps the rules that protect the customer', () => {
    expect(prompt).toMatch(/Nunca peças palavras-passe, códigos/);
    expect(prompt).toMatch(/nunca pagar adiantado/);
    expect(prompt).toMatch(/Não consegues ver a conta/);
    expect(prompt).toMatch(/Não prometas reembolsos/);
  });

  it('prepares the assistant for dictated questions and spoken answers', () => {
    expect(prompt).toMatch(/ditada por voz/);
    expect(prompt).toMatch(/lida em voz alta/);
  });
});

describe('plainReply', () => {
  it('leaves an ordinary answer alone', () => {
    expect(plainReply('Publicar é grátis. Pode ter 10 anúncios.')).toBe(
      'Publicar é grátis. Pode ter 10 anúncios.',
    );
  });

  it('removes emphasis, headings, list marks and link syntax', () => {
    const out = plainReply(
      '## Passos\n\n- Entre na **conta**\n* Escolha _Vender_\n\nVeja a [Ajuda](/ajuda) e `Planos`.',
    );
    expect(out).toBe('Passos\n\nEntre na conta\nEscolha Vender\n\nVeja a Ajuda e Planos.');
  });

  it('keeps prices, hyphens inside words and underscores inside words', () => {
    expect(plainReply('O e-Mola custa 1 500 MT - veja pro_loja.')).toBe(
      'O e-Mola custa 1 500 MT - veja pro_loja.',
    );
  });

  it('returns an empty string for an empty reply', () => {
    expect(plainReply('  \n ')).toBe('');
  });
});
