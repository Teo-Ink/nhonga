import type { Metadata } from 'next';
import { getDictionary } from '../lib/i18n/index';

// 404 in the site's own language and layout (UX-15 task 7): a search field and
// three ways back in, instead of the framework's English default.
const POPULAR = ['viaturas', 'imoveis', 'telemoveis'] as const;

export const metadata: Metadata = { title: 'Página não encontrada | Nhonga' };

export default async function NotFound() {
  const { t } = await getDictionary();
  return (
    <section className="notfound">
      <h1 className="notfound__title">{t.home.nf_title}</h1>
      <p className="notfound__body">{t.home.nf_body}</p>
      <form className="notfound__search" action="/pesquisa" method="get" role="search">
        <label className="sr-only" htmlFor="nf-q">
          {t.home.nf_search}
        </label>
        <input id="nf-q" className="field__input" name="q" placeholder={t.home.nf_search} />
        <button type="submit" className="btn btn--primary">
          {t.home.search_btn}
        </button>
      </form>
      <div className="notfound__links">
        {POPULAR.map((slug) => (
          <a key={slug} className="catchip" href={`/categoria/${slug}`}>
            {t.categories[slug]}
          </a>
        ))}
        <a className="catchip" href="/">
          {t.home.nf_home}
        </a>
      </div>
    </section>
  );
}
