import { describe, expect, it } from 'vitest';
import { heardText, pickVoice, speakable, speechLang } from './voice';

describe('assistant voice (AI-07)', () => {
  it('chooses the speech language from the site language', () => {
    expect(speechLang('pt')).toBe('pt-PT');
    expect(speechLang('en')).toBe('en-US');
    expect(speechLang('EN-gb')).toBe('en-US');
  });

  it('prefers an exact voice, then the same language, offline first', () => {
    const voices = [
      { lang: 'en-US', localService: true },
      { lang: 'pt-BR', localService: true },
      { lang: 'pt_PT', localService: false },
    ];
    expect(pickVoice(voices, 'pt-PT')).toBe(voices[2]);
    expect(pickVoice(voices.slice(0, 2), 'pt-PT')).toBe(voices[1]);
    expect(pickVoice([{ lang: 'fr-FR' }], 'pt-PT')).toBeNull();
    expect(pickVoice([], 'pt-PT')).toBeNull();
  });

  it('drops addresses and says the currency', () => {
    expect(speakable('Veja em https://nhonga.co.mz/ajuda ou em /planos. Custa 1 500 MT.')).toBe(
      'Veja em ou em . Custa 1 500 meticais.',
    );
    expect(speakable('O «Pro Loja» custa 1500MT')).toBe('O Pro Loja custa 1500 meticais');
  });

  it('cuts a long answer at the end of a sentence', () => {
    const long = `${'Uma frase curta. '.repeat(60)}`;
    const out = speakable(long, 100);
    expect(out.length).toBeLessThanOrEqual(100);
    expect(out.endsWith('.')).toBe(true);
  });

  it('joins what was heard into one clean line', () => {
    expect(heardText([[{ transcript: ' como   publico ' }], [{ transcript: 'um anúncio' }]])).toBe(
      'como publico um anúncio',
    );
    expect(heardText([])).toBe('');
  });
});
