import { describe, expect, it } from 'vitest';
import { classifyPhoto, decideListing, parseJudgement, ruleFindings } from './moderation-rules.js';

describe('photo labels (AI-09)', () => {
  it('blocks explicit and violent photos, reviews weapons, passes swimwear', () => {
    expect(classifyPhoto([{ name: 'Explicit Nudity', parent: '', confidence: 97 }]).verdict).toBe(
      'block',
    );
    expect(
      classifyPhoto([{ name: 'Graphic Violence', parent: 'Violence', confidence: 90 }]),
    ).toEqual({
      verdict: 'block',
      reasons: ['violência ou imagens chocantes'],
    });
    expect(classifyPhoto([{ name: 'Weapons', parent: 'Violence', confidence: 92 }])).toEqual({
      verdict: 'review',
      reasons: ['armas'],
    });
    expect(
      classifyPhoto([{ name: 'Swimwear or Underwear', parent: '', confidence: 99 }]).verdict,
    ).toBe('allow');
    expect(
      classifyPhoto([{ name: 'Alcoholic Beverages', parent: 'Alcohol', confidence: 99 }]).verdict,
    ).toBe('allow');
  });

  it('ignores labels below 80 % confidence', () => {
    expect(classifyPhoto([{ name: 'Explicit Nudity', parent: '', confidence: 60 }]).verdict).toBe(
      'allow',
    );
  });
});

describe('word rules (AI-09)', () => {
  it('blocks betting, firearms and code requests', () => {
    expect(ruleFindings('Ganhe com apostas na 1xBet').reasons).toContain('publicidade a apostas');
    expect(ruleFindings('Vendo pistola com munição').verdict).toBe('block');
    expect(ruleFindings('Manda-me o código que recebeste').reasons).toContain(
      'pede códigos ou PIN',
    );
  });

  it('flags advance payment for review and passes normal listings', () => {
    expect(ruleFindings('Pague o sinal antes de ver, depois envio').verdict).toBe('review');
    expect(ruleFindings('Toyota Hilux 2015, 4x4, negociável, Tete')).toEqual({
      verdict: 'allow',
      reasons: [],
    });
    expect(ruleFindings('Camisola do Ferroviário, tamanho M').verdict).toBe('allow');
    expect(ruleFindings('Aposte na qualidade: sofás novos').verdict).toBe('allow');
    expect(ruleFindings('Dicas de apostas desportivas').verdict).toBe('review');
  });
});

describe('AI answers (AI-09)', () => {
  it('reads a listing verdict and clamps the risk', () => {
    expect(
      parseJudgement('Aqui está: {"verdict":"block","risk":140,"reasons":["burla provável"]}'),
    ).toEqual({
      verdict: 'block',
      risk: 100,
      reasons: ['burla provável'],
    });
  });

  it('turns a report suggestion into a verdict', () => {
    expect(parseJudgement('{"suggestion":"keep","risk":15,"reasons":[]}')?.verdict).toBe('allow');
    expect(parseJudgement('{"suggestion":"remove","risk":85,"reasons":["armas"]}')?.verdict).toBe(
      'block',
    );
  });

  it('keeps a complaint draft', () => {
    const j = parseJudgement('{"topic":"burla","urgency":90,"reply":"Lamentamos o sucedido."}');
    expect(j).toMatchObject({ topic: 'burla', risk: 90, reply: 'Lamentamos o sucedido.' });
  });

  it('returns null for no answer or nonsense', () => {
    expect(parseJudgement(null)).toBeNull();
    expect(parseJudgement('não sei')).toBeNull();
    expect(parseJudgement('{"foo":1}')).toBeNull();
  });
});

describe('listing decision (AI-09)', () => {
  const allow = { verdict: 'allow' as const, reasons: [] };
  it('publishes a clean listing', () => {
    expect(
      decideListing({
        photos: [allow],
        rules: allow,
        ai: { verdict: 'allow', risk: 5, reasons: [] },
      }).action,
    ).toBe('publish');
  });

  it('hides a listing with a blocked photo or a high AI risk', () => {
    expect(
      decideListing({ photos: [{ verdict: 'block', reasons: ['armas'] }], rules: allow, ai: null }),
    ).toMatchObject({
      action: 'hold',
      reasons: ['foto: armas'],
    });
    expect(
      decideListing({
        photos: [],
        rules: allow,
        ai: { verdict: 'block', risk: 85, reasons: ['burla'] },
      }).action,
    ).toBe('hold');
  });

  it('publishes but flags a doubtful listing', () => {
    expect(
      decideListing({
        photos: [],
        rules: { verdict: 'review', reasons: ['pede pagamento adiantado'] },
        ai: null,
      }).action,
    ).toBe('publish_flag');
  });

  it('never holds on the AI alone when it is unsure', () => {
    expect(
      decideListing({ photos: [], rules: allow, ai: { verdict: 'review', risk: 55, reasons: [] } })
        .action,
    ).toBe('publish_flag');
  });
});
