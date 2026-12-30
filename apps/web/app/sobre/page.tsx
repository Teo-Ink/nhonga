import type { Metadata } from 'next';
import { COMPANY } from '../../lib/company';
import { SHARE_IMAGE } from '../../lib/seo';

const TITLE = 'Sobre o Nhonga';
const DESCRIPTION =
  'O Nhonga é um mercado moçambicano de anúncios: comprar e vender em todo o país, com lojas verificadas e contacto directo com o vendedor.';

export const metadata: Metadata = {
  title: `${TITLE} | Nhonga`,
  description: DESCRIPTION,
  alternates: { canonical: '/sobre' },
  openGraph: { title: TITLE, description: DESCRIPTION, url: '/sobre', images: SHARE_IMAGE },
};

// SITE-04: a visitor (and a partner, a bank, a store reviewer) could not find
// out who runs the site. Only facts on record are stated here; what the company
// has not published yet (NUIT, street address) is simply left out.
export default function AboutPage() {
  const wa = COMPANY.phone.replace(/\D/g, '');
  return (
    <section className="section spotpage" aria-labelledby="about-title">
      <h1 className="section__title" id="about-title">
        {TITLE}
      </h1>
      <p className="spotpage__lead">{DESCRIPTION}</p>

      <h2 className="spotpage__h2">O que é</h2>
      <p>
        No Nhonga qualquer pessoa ou loja publica um anúncio grátis e fala directamente com quem
        quer comprar, por mensagem, chamada ou WhatsApp. Há anúncios de todas as províncias, e cada
        um mostra onde o artigo está.
      </p>

      <h2 className="spotpage__h2">Como cuidamos da confiança</h2>
      <ul className="safetylist">
        <li>Lojas verificadas têm um selo, dado depois de confirmarmos quem são.</li>
        <li>
          Os anúncios passam por regras antes de aparecerem, e qualquer pessoa pode denunciar.
        </li>
        <li>
          O número de telefone de quem vende só aparece a pedido, para travar recolhas em massa.
        </li>
        <li>
          Os conselhos para comprar e vender sem riscos estão em <a href="/seguranca">Segurança</a>.
        </li>
      </ul>

      <h2 className="spotpage__h2">Quem está por trás</h2>
      <p>
        O Nhonga é desenvolvido e gerido pela <strong>{COMPANY.legalName}</strong>, empresa
        moçambicana com sede em {COMPANY.city}.
      </p>

      <h2 className="spotpage__h2">Contactos</h2>
      <ul className="safetylist">
        <li>
          Email: <a href={`mailto:${COMPANY.email}`}>{COMPANY.email}</a>
        </li>
        <li>
          WhatsApp: <a href={`https://wa.me/${wa}`}>{COMPANY.phone}</a>
        </li>
        <li>
          Dúvidas sobre o uso do site: <a href="/ajuda">Ajuda e suporte</a>
        </li>
        <li>
          Um problema com um anúncio ou uma loja: <a href="/reclamacoes">Reclamações</a>
        </li>
      </ul>

      <p className="account__muted">
        Veja também os <a href="/termos">Termos de uso</a> e a{' '}
        <a href="/privacidade">Privacidade</a>.
      </p>
    </section>
  );
}
