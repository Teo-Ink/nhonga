import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { messageBlocked, messageRisk } from './message-risk.js';

describe('message scam warnings (GROW-03)', () => {
  it('flags the common scams', () => {
    expect(messageRisk('Para reservar envie 2000 MT de sinal pelo M-Pesa')).toBe('advance');
    expect(messageRisk('Pague primeiro e eu mando o telemóvel pela transportadora')).toBe(
      'advance',
    );
    expect(messageRisk('Me manda o código que chegou no seu telemóvel')).toBe('code');
    expect(messageRisk('Qual é o seu PIN?')).toBe('code');
    expect(messageRisk('Mano, enviei 5000 por engano, pode devolver?')).toBe('reversal');
    expect(messageRisk('Veja aqui http://promo-mpesa.xyz/ganhe')).toBe('link');
  });

  it('leaves ordinary messages alone', () => {
    for (const ok of [
      'Ainda está disponível?',
      'Posso ver amanhã às 10h no Shoprite da Matola?',
      'Faz por 15 mil?',
      'Pago quando vir o produto.',
      'Veja o anúncio https://nhonga.co.mz/produto/sofa-3-lugares',
      'Envio fotos daqui a pouco',
    ]) {
      expect(messageRisk(ok), ok).toBeNull();
    }
  });

  it('is the same file in the app', () => {
    const here = readFileSync(new URL('./message-risk.ts', import.meta.url), 'utf8');
    const app = readFileSync(
      new URL('../../../apps/mobile/src/lib/message-risk.ts', import.meta.url),
      'utf8',
    );
    expect(app).toBe(here);
  });
});

describe('messageBlocked (AUD-14)', () => {
  it("refuses a message that asks for the other person's code", () => {
    for (const t of [
      'Manda-me o código que recebeste por SMS',
      'envie o código de confirmação por favor',
      'Qual é o código que recebeu?',
      'passa o codigo do mpesa',
      'diga-me o PIN',
    ])
      expect(messageBlocked(t), t).toBe(true);
  });
  it('lets ordinary talk about codes through', () => {
    for (const t of [
      'Nunca partilhe o código com ninguém',
      'Envie o código de rastreio quando despachar',
      'Qual é o código postal?',
      'Ainda está disponível? Posso ver amanhã?',
      'Da loja até à Matola quanto custa?',
    ])
      expect(messageBlocked(t), t).toBe(false);
  });
});
