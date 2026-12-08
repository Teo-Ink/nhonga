import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Pagamento · Nhonga', robots: { index: false } };

// Where the payment provider sends people who paid from the mobile app. The
// browser tab they are in has no website session, so this page asks for
// nothing: it says what happens next and hands back to the app, which checks
// how the payment ended. (Phone test, 8 December: the website's own payment
// page said "Pagamento não encontrado" here.)
export default async function AppPaymentReturn({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const safe = /^[0-9a-f-]{36}$/i.test(id) ? id : '';
  const back = safe ? `nhonga://pagamento/${safe}` : 'nhonga://conta';
  return (
    <main className="container paypage">
      <div className="paystatus paystatus--pending" role="status">
        <div className="paystatus__icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="28" height="28">
            <path
              d="M5 12.5l4.5 4.5L19 7.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <h1 className="paystatus__title">Volte à aplicação Nhonga</h1>
        <p className="paystatus__body">
          A aplicação confirma o pagamento e mostra o saldo. Se aprovou no telemóvel, o saldo
          aparece assim que a operadora confirmar.
        </p>
        <div className="paystatus__actions">
          <a className="btn btn--primary" href={back}>
            Voltar à aplicação
          </a>
        </div>
        <p className="paystatus__body">Se a aplicação não abrir, feche esta página.</p>
      </div>
    </main>
  );
}
