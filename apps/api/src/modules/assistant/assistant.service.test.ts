import { describe, expect, it } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../config/config.schema.js';
import { AssistantError, AssistantService, parseSearch } from './assistant.service.js';
import type { ChatMessage } from './assistant.types.js';

// Minimal ConfigService double for the keys the service reads.
function fakeConfig(
  apiKey: string | null,
  ratePerMin = 15,
  cap = 0,
): ConfigService<AppConfig, true> {
  const values: Record<string, unknown> = {
    assistantApiKey: apiKey,
    assistantModel: 'claude-sonnet-5-5',
    assistantRatePerMin: ratePerMin,
    assistantMonthlyTokenCap: cap,
  };
  return { get: (key: string) => values[key] } as unknown as ConfigService<AppConfig, true>;
}

const user = (content: string): ChatMessage => ({ role: 'user', content });

describe('AssistantService', () => {
  it('reports not configured and answers with a notice when no API key is set', async () => {
    const svc = new AssistantService(fakeConfig(null));
    expect(svc.configured).toBe(false);
    const reply = await svc.chat([user('Como pago?')]);
    expect(reply.configured).toBe(false);
    // The notice is shown to customers: no key names, no "demo".
    expect(reply.reply).toContain('Ajuda');
    expect(reply.reply).not.toMatch(/ANTHROPIC|demonstra/i);
  });

  it('reports configured when a key is present', () => {
    const svc = new AssistantService(fakeConfig('sk-ant-test'));
    expect(svc.configured).toBe(true);
  });

  it('rejects an empty transcript', async () => {
    const svc = new AssistantService(fakeConfig(null));
    await expect(svc.chat([])).rejects.toBeInstanceOf(AssistantError);
  });

  it('rejects when the last message is not from the user', async () => {
    const svc = new AssistantService(fakeConfig(null));
    await expect(
      svc.chat([user('oi'), { role: 'assistant', content: 'olá' }]),
    ).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('rejects an over-long message', async () => {
    const svc = new AssistantService(fakeConfig(null));
    await expect(svc.chat([user('x'.repeat(2001))])).rejects.toMatchObject({
      code: 'invalid_input',
    });
  });

  it('rejects an empty message body', async () => {
    const svc = new AssistantService(fakeConfig(null));
    await expect(svc.chat([user('   ')])).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('rate-limits a client after the per-minute allowance', async () => {
    const svc = new AssistantService(fakeConfig(null, 2)); // 2 requests / minute
    await svc.chat([user('1')], '1.2.3.4');
    await svc.chat([user('2')], '1.2.3.4');
    await expect(svc.chat([user('3')], '1.2.3.4')).rejects.toMatchObject({ code: 'rate_limited' });
    // A different client is unaffected.
    await expect(svc.chat([user('a')], '5.6.7.8')).resolves.toMatchObject({ configured: false });
  });
});

describe('parseSearch', () => {
  it('reads the query and the filters, prices in cents', () => {
    expect(
      parseSearch(
        '{"query":"toyota","category":"viaturas","province":"mpm","minPrice":null,"maxPrice":500000,"sort":"price_asc"}',
      ),
    ).toEqual({
      query: 'toyota',
      category: 'viaturas',
      province: 'MPM',
      maxPriceCents: 50_000_000,
      sort: 'price_asc',
    });
  });

  it('drops a province, a sort or a price that is not valid', () => {
    expect(
      parseSearch('{"query":"sofá","province":"LISBOA","minPrice":-5,"maxPrice":"abc","sort":"x"}'),
    ).toEqual({ query: 'sofá' });
  });

  it('swaps a reversed price range', () => {
    expect(parseSearch('{"query":"tv","minPrice":20000,"maxPrice":10000}')).toEqual({
      query: 'tv',
      minPriceCents: 1_000_000,
      maxPriceCents: 2_000_000,
    });
  });

  it('keeps a request that is filters only', () => {
    expect(parseSearch('{"query":"","category":"imoveis","province":"SOF"}')).toEqual({
      query: '',
      category: 'imoveis',
      province: 'SOF',
    });
  });

  it('accepts a fenced reply and falls back to plain text', () => {
    expect(parseSearch('```json\n{"query":"bicicleta"}\n```')).toEqual({ query: 'bicicleta' });
    expect(parseSearch('bicicleta de montanha')).toEqual({ query: 'bicicleta de montanha' });
  });
});
