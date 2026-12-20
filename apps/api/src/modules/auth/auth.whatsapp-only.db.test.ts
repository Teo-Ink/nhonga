import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';

// AUTH-13: with WhatsApp set up and no SMS contract, sign-in offers WhatsApp
// only, and a WhatsApp failure says what to do instead of promising an SMS.
// SMS_MODE=live without a gateway is the production situation; it is read when
// the module loads, so the module is imported after the environment is set.
describe.skipIf(!hasTestDb)('sign-in codes with WhatsApp and no SMS contract (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let AuthService: typeof import('./auth.service.js').AuthService;
  const meta = vi.fn();

  beforeAll(async () => {
    vi.stubEnv('SMS_MODE', 'live');
    vi.stubEnv('SMS_GATEWAY_URL', '');
    vi.stubEnv('WHATSAPP_PHONE_NUMBER_ID', '1234567890');
    vi.stubEnv('WHATSAPP_ACCESS_TOKEN', 'test-token');
    vi.stubGlobal('fetch', meta);
    vi.resetModules();
    ({ AuthService } = await import('./auth.service.js'));
    migrateTestDb();
    ({ db, close } = openTestDb());
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await close();
  });

  const freshPhone = () => `84${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;

  it('offers WhatsApp only', () => {
    expect(new AuthService(db).otpChannels()).toEqual(['whatsapp']);
  });

  it('sends by WhatsApp even when SMS is asked for', async () => {
    meta.mockResolvedValueOnce(
      new Response(JSON.stringify({ messages: [{ id: 'wamid.1' }] }), { status: 200 }),
    );
    const r = await new AuthService(db).requestOtp(freshPhone(), 'login', 'sms');
    expect(r.channel).toBe('whatsapp');
    expect(r).not.toHaveProperty('devCode');
  });

  it('says what to do when WhatsApp refuses the number', async () => {
    meta.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 131026 } }), { status: 400 }),
    );
    await expect(new AuthService(db).requestOtp(freshPhone())).rejects.toMatchObject({
      code: 'whatsapp_unavailable',
      userMessage: expect.stringMatching(/Google ou Facebook/),
    });
  });
});
