import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';

// AUTH-13: production before the SMS contract and the WhatsApp number exist.
// The secrets still hold the placeholder; phone sign-in must refuse clearly,
// store nothing and never hand a code back.
describe.skipIf(!hasTestDb)('sign-in codes with neither SMS nor WhatsApp (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let AuthService: typeof import('./auth.service.js').AuthService;

  beforeAll(async () => {
    vi.stubEnv('SMS_MODE', 'live');
    vi.stubEnv('SMS_GATEWAY_URL', 'definir-chave');
    vi.stubEnv('SMS_GATEWAY_TOKEN', 'definir-chave');
    vi.stubEnv('WHATSAPP_PHONE_NUMBER_ID', 'definir-chave');
    vi.stubEnv('WHATSAPP_ACCESS_TOKEN', 'definir-chave');
    vi.resetModules();
    ({ AuthService } = await import('./auth.service.js'));
    migrateTestDb();
    ({ db, close } = openTestDb());
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await close();
  });

  it('refuses phone sign-in and points to Google or Facebook', async () => {
    const phone = `84${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;
    await expect(new AuthService(db).requestOtp(phone)).rejects.toMatchObject({
      code: 'sms_unavailable',
      userMessage: expect.stringMatching(/Google ou Facebook/),
    });
  });
});
