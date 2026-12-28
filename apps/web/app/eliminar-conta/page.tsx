import type { Metadata } from 'next';
import { LegalPage } from '../../components/legal/LegalPage';

export const metadata: Metadata = {
  alternates: { canonical: '/eliminar-conta' },
  title: 'Eliminar a conta · Nhonga',
  description: 'Como eliminar a sua conta do Nhonga e que dados são apagados.',
};

// Public page the app stores ask for (AUD-06): how to delete an account,
// reachable without signing in. What is deleted and what stays mirrors
// apps/api/src/modules/auth/account.service.ts.
export default function DeleteAccountPage() {
  return (
    <LegalPage title="Eliminar a conta" updated="13 de dezembro de 2026" draft={false}>
      <p>
        Pode eliminar a sua conta do Nhonga a qualquer momento, sem custos. A eliminação é imediata
        e não pode ser desfeita.
      </p>

      <h2>Como eliminar</h2>
      <ul>
        <li>
          <strong>Na app:</strong> Conta → Privacidade e conta → Eliminar a conta.
        </li>
        <li>
          <strong>No site:</strong> entre na sua conta e abra{' '}
          <a href="/conta/privacidade">Conta → Privacidade e conta</a> → Eliminar a conta.
        </li>
        <li>
          <strong>Por email</strong>, se já não conseguir entrar: escreva para{' '}
          <strong>ceo@tcconsultoria.co.mz</strong> a partir do contacto que usa connosco, com o
          número de telemóvel da conta. Podemos pedir uma confirmação por SMS para garantir que o
          pedido é seu.
        </li>
      </ul>
      <p>Antes de eliminar, pode descarregar uma cópia dos seus dados na mesma página.</p>

      <h2>O que acontece</h2>
      <ul>
        <li>o seu número de telemóvel, nome e dados de perfil;</li>
        <li>os seus favoritos, moradas, notificações e pesquisas guardadas;</li>
        <li>os seus anúncios são retirados do site e da app de imediato;</li>
        <li>as sessões abertas, em todos os aparelhos;</li>
        <li>as ligações a contas Google ou Facebook, se as usou.</li>
      </ul>

      <h2>O que fica</h2>
      <ul>
        <li>os registos de pagamentos e da carteira, pelo prazo que a lei fiscal exige;</li>
        <li>
          as mensagens e avaliações que já enviou a outras pessoas, que passam a aparecer como
          «Conta eliminada», sem o seu nome nem o seu número.
        </li>
      </ul>
      <p>
        Mais detalhes na <a href="/privacidade">Política de Privacidade</a>.
      </p>
    </LegalPage>
  );
}
