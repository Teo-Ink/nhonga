'use client';
import { useEffect, useState } from 'react';
import { useDict } from '../i18n/DictProvider';
import { formatPrice } from '../../lib/format';
import type { Purchase } from '../../lib/purchases';

/** A link to "Compras e vendas", only where the Compra Protegida is on. */
export function PurchasesTab() {
  const t = useDict().purchases;
  const [on, setOn] = useState(false);
  useEffect(() => {
    fetch('/api/purchases')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { enabled?: boolean } | null) => setOn(d?.enabled === true))
      .catch(() => {});
  }, []);
  return on ? (
    <a className="accttab" href="/compras">
      {t.list_title}
    </a>
  ) : null;
}

export function PurchaseList() {
  const t = useDict().purchases;
  const [items, setItems] = useState<Purchase[] | 'loading' | 'signin' | 'error'>('loading');
  useEffect(() => {
    fetch('/api/purchases')
      .then(async (r) => {
        if (r.status === 401) return setItems('signin');
        setItems(r.ok ? ((await r.json()) as { items: Purchase[] }).items : 'error');
      })
      .catch(() => setItems('error'));
  }, []);
  if (items === 'loading') return <p role="status">{t.loading}</p>;
  if (items === 'error') return <p role="alert">{t.error}</p>;
  if (items === 'signin') {
    return (
      <a className="btn btn--primary" href="/entrar?next=/compras">
        {t.sign_in}
      </a>
    );
  }
  if (items.length === 0) return <p className="account__muted">{t.none}</p>;
  return (
    <ul className="offers">
      {items.map((p) => (
        <li key={p.id} className="offers__item">
          <a className="offers__title" href={`/compras/${p.id}`}>
            {p.product.title}
          </a>
          <p className="offers__line">
            {p.side === 'buyer' ? t.bought_from : t.sold_to} {p.otherName},{' '}
            {formatPrice(p.totalCents)}
          </p>
          <p className="offers__status">{t.status[p.status]}</p>
        </li>
      ))}
    </ul>
  );
}
