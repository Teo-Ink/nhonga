import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cleanCode, codeFromSms, formatPhone, phoneDigits, phoneOperator } from './phone-input.ts';

describe('phone input', () => {
  it('spaces the number as it is typed', () => {
    assert.equal(formatPhone('8'), '8');
    assert.equal(formatPhone('841'), '84 1');
    assert.equal(formatPhone('841234567'), '84 123 4567');
    assert.equal(formatPhone('8412345678999'), '84 123 4567');
  });
  it('lets +258 be typed one digit at a time', () => {
    let v = '';
    for (const ch of '+258841234567') v = formatPhone(v.replace(/\s/g, '') + ch);
    assert.equal(v, '84 123 4567');
    let w = '';
    for (const ch of '00258861234567') w = formatPhone(w.replace(/\s/g, '') + ch);
    assert.equal(w, '86 123 4567');
  });
  it('drops a pasted country code', () => {
    assert.equal(formatPhone('+258 84 123 4567'), '84 123 4567');
    assert.equal(formatPhone('00258841234567'), '84 123 4567');
  });
  it('knows the network of a complete number only', () => {
    assert.equal(phoneOperator('84 123 4567'), 'Vodacom');
    assert.equal(phoneOperator('86 123 4567'), 'Movitel');
    assert.equal(phoneOperator('82 123 4567'), 'Tmcel');
    assert.equal(phoneOperator('84 123 456'), null);
    assert.equal(phoneOperator('81 123 4567'), null);
    assert.equal(phoneDigits('84 123 4567'), '841234567');
  });
  it('keeps six digits of a code', () => {
    assert.equal(cleanCode('12a34 5678'), '123456');
  });
  it('finds the code in the SMS, not other numbers', () => {
    const sms = 'Nhonga: o seu codigo e 123456. Valido 10 minutos.';
    assert.equal(codeFromSms(`${sms}\n\nFA+9qCX9VSu`), '123456');
    assert.equal(codeFromSms(`${sms}\n\n@nhonga.co.mz #123456`), '123456');
    assert.equal(codeFromSms('Saldo: 12345678 MT'), '');
    assert.equal(codeFromSms('Sem codigo'), '');
  });
});
