import { describe, expect, it } from 'vitest';
import { COMPANY, missingCompanyDetails } from './company';

describe('company details', () => {
  it('has the contacts people use', () => {
    expect(COMPANY.email).toMatch(/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/);
    expect(COMPANY.phone.replace(/\s/g, '')).toMatch(/^\+2588[2-7]\d{7}$/);
  });

  it('lists what is still missing, and nothing once complete', () => {
    expect(
      missingCompanyDetails({
        ...COMPANY,
        nuit: null,
        address: null,
        commercialRegistry: null,
        intic: null,
      }),
    ).toEqual(['NUIT', 'morada', 'registo comercial', 'INTIC']);
    expect(
      missingCompanyDetails({
        ...COMPANY,
        nuit: '400000000',
        address: 'Av. X',
        commercialRegistry: '1',
        intic: '2',
      }),
    ).toEqual([]);
  });
});
