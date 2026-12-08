import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { redirectSystemPath } from './links.ts';

describe('links into the app', () => {
  it('sends the payment return link to the account, and leaves others alone', () => {
    assert.equal(redirectSystemPath({ path: 'nhonga://pagamento/abc', initial: false }), '/conta');
    assert.equal(redirectSystemPath({ path: '/pagamento/abc', initial: true }), '/conta');
    assert.equal(redirectSystemPath({ path: '/pagamento', initial: false }), '/conta');
    assert.equal(redirectSystemPath({ path: '/produto/carro', initial: false }), '/produto/carro');
    assert.equal(redirectSystemPath({ path: 'nhonga://auth?code=x', initial: false }), '/conta');
    assert.equal(redirectSystemPath({ path: '/auth?code=x', initial: true }), '/conta');
    assert.equal(redirectSystemPath({ path: '/autor/ana', initial: false }), '/autor/ana');
  });
});
