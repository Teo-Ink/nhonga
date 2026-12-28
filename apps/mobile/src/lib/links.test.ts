import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { noticePath, redirectSystemPath } from './links.ts';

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

describe('a tapped notification', () => {
  it('opens the page it is about, or the nearest one the app has', () => {
    assert.equal(noticePath('/mensagens/abc'), '/mensagens/abc');
    assert.equal(noticePath('/produto/toyota-vitz'), '/produto/toyota-vitz');
    assert.equal(noticePath('/loja/ana'), '/loja/ana');
    assert.equal(noticePath('/compras/abc'), '/compras/abc');
    assert.equal(noticePath('/vender/planos#visibilidade-ia'), '/planos');
    assert.equal(noticePath('/vender/propostas'), '/conta');
    assert.equal(
      noticePath('/pesquisa?q=casa+gaza&category=imoveis&maxPrice=5'),
      '/?category=imoveis&q=casa%20gaza',
    );
  });
  it('ignores what is not a Nhonga address', () => {
    for (const bad of [undefined, 5, '', 'https://x.example', '//x.example', '/\\x.example'])
      assert.equal(noticePath(bad), null);
  });
});
