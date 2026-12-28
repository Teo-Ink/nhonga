import type { Metadata } from 'next';
import { LegalPage } from '../../components/legal/LegalPage';
import { Fill } from '../../components/legal/Fill';
import { COMPANY } from '../../lib/company';

export const metadata: Metadata = {
  alternates: { canonical: '/termos' },
  title: 'Termos de Uso · Nhonga',
  description: 'As regras para comprar, vender e anunciar no Nhonga.',
};

// DRAFT for legal review. Fill in the [bracketed] items and set draft={false}
// once approved by a lawyer qualified in Mozambique.
export default function TermsPage() {
  return (
    <LegalPage title="Termos de Uso" updated="15 de dezembro de 2026" draft>
      <p>
        Bem-vindo ao Nhonga, um mercado online de anúncios classificados em Moçambique. Estes Termos
        regulam o uso do site nhonga.co.mz, das aplicações móveis e dos serviços associados (o
        «Nhonga»), explorados por <strong>{COMPANY.legalName}</strong>, NUIT{' '}
        <Fill value={COMPANY.nuit} blank="número" />, com sede em{' '}
        <Fill value={COMPANY.address} blank="morada" />, {COMPANY.city}. Ao criar uma conta ou usar
        o Nhonga, aceita estes Termos e a nossa <a href="/privacidade">Política de Privacidade</a>.
      </p>

      <h2>1. Quem pode usar o Nhonga</h2>
      <p>
        Para criar conta, publicar anúncios ou pagar serviços tem de ter pelo menos 18 anos e um
        número de telemóvel moçambicano válido, que confirmamos com um código enviado por WhatsApp.
        É responsável pela segurança do seu telemóvel e por tudo o que for feito na sua conta. Cada
        pessoa ou empresa deve usar uma única conta.
      </p>

      <h2>2. O papel do Nhonga</h2>
      <p>
        O Nhonga é uma plataforma que liga quem vende a quem compra. Não somos parte das vendas
        combinadas entre utilizadores, não somos donos dos artigos anunciados e não garantimos a sua
        qualidade, segurança, legalidade ou a veracidade dos anúncios. O preço, a entrega e o
        pagamento de cada negócio são combinados diretamente entre comprador e vendedor.
      </p>
      <p>
        Recomendamos: ver o artigo antes de pagar, encontrar-se em locais públicos e nunca enviar
        dinheiro adiantado a quem não conhece. Veja os conselhos em{' '}
        <a href="/seguranca">Segurança</a>.
      </p>

      <h2>3. Anúncios</h2>
      <p>Ao publicar um anúncio, garante que:</p>
      <ul>
        <li>tem o direito de vender ou oferecer o que anuncia;</li>
        <li>a descrição, o preço e as fotografias são verdadeiros e atuais;</li>
        <li>as fotografias são suas ou tem autorização para as usar;</li>
        <li>cumpre a lei moçambicana aplicável ao artigo ou serviço.</li>
      </ul>
      <p>É proibido anunciar, entre outros:</p>
      <ul>
        <li>armas, munições e explosivos;</li>
        <li>drogas, medicamentos sujeitos a receita e substâncias controladas;</li>
        <li>artigos roubados, contrafeitos ou que violem direitos de terceiros;</li>
        <li>animais ou produtos de espécies protegidas;</li>
        <li>
          documentos de identificação, cartões SIM registados em nome de outra pessoa ou contas;
        </li>
        <li>conteúdo sexual, ofensivo, discriminatório ou que incite à violência;</li>
        <li>esquemas de pirâmide, empréstimos ilegais ou ofertas de emprego enganosas;</li>
        <li>apostas, jogos de fortuna e azar e lotarias.</li>
      </ul>
      <p>
        Para publicar é preciso uma conta com o telemóvel confirmado. Cada loja pode publicar até 10
        anúncios por dia; para mais, contacte-nos.
      </p>
      <p>
        Podemos rever, recusar, editar a categoria ou remover anúncios que violem estes Termos, e
        suspender contas em caso de abuso, fraude ou violações repetidas. Pode denunciar um anúncio
        com o botão «Denunciar» na página do anúncio, e bloquear quem lhe envia mensagens.
      </p>
      <p>
        Para proteger os utilizadores, os anúncios e as fotografias passam por verificações
        automáticas, incluindo inteligência artificial. Um anúncio com sinais de risco pode ficar em
        revisão, sem estar visível, até a equipa do Nhonga o ver, normalmente no mesmo dia. As
        decisões de retirar um anúncio ou suspender uma conta são sempre tomadas por uma pessoa da
        equipa. Se discordar de uma decisão, pode pedir que seja revista, pelos contactos abaixo.
      </p>

      <h2>4. Serviços pagos e carteira</h2>
      <p>
        Publicar anúncios é gratuito. São pagos os serviços opcionais: destaques, planos «Nhonga
        Pro», pacotes e publicidade. Os pagamentos são feitos por M-Pesa ou e-Mola, através de
        prestadores de pagamento autorizados (PaySuite e, como alternativa, PawaPay). O Nhonga não
        vê nem guarda o seu PIN.
      </p>
      <p>
        Os planos «Nhonga Pro» são pagos com o saldo da carteira, por períodos de 30 dias, 3 meses
        ou 12 meses. Não se renovam sozinhos: cada renovação é feita por si. Quando um plano
        termina, os seus anúncios mantêm-se publicados; passados 7 dias, os novos anúncios ficam
        sujeitos aos limites do nível grátis. Os destaques incluídos num plano só podem ser usados
        enquanto o plano estiver ativo. Os destaques ganhos com convites («Convide e ganhe») não
        dependem de um plano, não têm valor em dinheiro e são retirados se o convite for falso (por
        exemplo, contas criadas pela mesma pessoa).
      </p>
      <p>
        No «Modo IA», o Nhonga mostra os 5 anúncios que melhor correspondem ao pedido. As lojas sem
        plano pago aparecem nesses 5 resultados até 30 vezes por mês (cada pessoa que vê conta uma
        vez por mês); avisamos a loja de quantas vezes lhe restam. Com a «Visibilidade IA» (200 MT
        por 30 dias, paga com o saldo da carteira) ou com um plano «Nhonga Pro», a loja aparece sem
        esse limite. Este limite só se aplica ao «Modo IA»: os anúncios continuam na pesquisa
        normal, nas categorias e na página da loja. A ordem dos resultados não é garantida.
      </p>
      <p>
        O saldo da carteira e os pontos só podem ser usados em serviços do Nhonga, não são
        convertíveis em dinheiro e não rendem juros. Os preços são apresentados em meticais (MT),
        com IVA incluído. Pode cancelar a compra de um serviço pago no prazo de 7 dias a contar da
        compra, sem indicar motivo, e reembolsamos o valor em 30 dias no máximo. Se pedir que o
        serviço comece de imediato, o que confirma no momento da compra, deixa de poder cancelar a
        partir da ativação, salvo se o serviço não for prestado por falha nossa ou nos casos
        previstos na lei.
      </p>
      <p>
        Se carregou a carteira e ainda não gastou esse saldo, pode pedir o reembolso para o mesmo
        meio de pagamento que usou, escrevendo para os contactos abaixo, até 30 dias depois do
        carregamento; pagamos o reembolso em 30 dias no máximo. Bónus e pontos oferecidos não são
        reembolsáveis. Isto não limita o direito de livre resolução nem outros direitos que a lei
        lhe dê como consumidor.
      </p>

      <h3>Propostas de preço</h3>
      <p>
        Pode propor ao anunciante um preço mais baixo do que o do anúncio. O anunciante pode
        aceitar, recusar ou responder com outro preço. O preço aceite ou respondido é mostrado só a
        si, no anúncio, durante 7 dias, e não muda o preço para as outras pessoas. Uma proposta não
        obriga nenhuma das partes a fazer o negócio: o pagamento, a entrega e as condições continuam
        a ser combinados diretamente entre si e o anunciante. Não envie propostas em massa nem
        propostas que não pensa cumprir.
      </p>

      <h2>5. Mensagens e conduta</h2>
      <p>
        As mensagens servem para combinar negócios. Não é permitido enviar spam, ameaças, assédio,
        pedidos de dados pessoais ou bancários, nem tentar levar o outro utilizador a pagar fora de
        canais seguros. Pode denunciar uma mensagem que recebeu. Um filtro automático não entrega
        mensagens que pedem códigos, PIN ou senhas, e podemos analisar e remover mensagens
        denunciadas ou assinaladas por esse filtro, para proteger os utilizadores.
      </p>

      <h2>6. Conteúdo e propriedade intelectual</h2>
      <p>
        O conteúdo que publica continua a ser seu. Para que o Nhonga funcione, concede-nos uma
        licença gratuita e não exclusiva para alojar, mostrar, adaptar (por exemplo, redimensionar
        fotografias) e divulgar esse conteúdo no Nhonga e na sua promoção, enquanto o anúncio
        estiver publicado. A marca, o design e o software do Nhonga pertencem a{' '}
        <strong>{COMPANY.legalName}</strong>.
      </p>

      <h2>7. Responsabilidade</h2>
      <p>
        Fazemos o possível para manter o Nhonga disponível e seguro, mas não garantimos
        funcionamento sem interrupções. Na medida permitida pela lei, não respondemos por perdas
        resultantes de negócios entre utilizadores, de conteúdo publicado por terceiros ou de falhas
        de serviços de terceiros (operadoras, prestadores de pagamento). Esta limitação não se
        aplica em caso de dolo ou culpa grave do Nhonga, nem quando, depois de avisados de um
        conteúdo ilegal, não o removermos em prazo razoável. Nada nestes Termos exclui direitos que
        a lei lhe garante como consumidor.
      </p>

      <h2>8. Encerrar a conta</h2>
      <p>
        Pode eliminar a sua conta a qualquer momento, no site (Conta → Privacidade e conta) ou na
        app (Conta → Eliminar a minha conta). A eliminação é imediata. Podemos suspender ou encerrar
        contas que violem estes Termos. O saldo carregado e não utilizado é reembolsado a pedido,
        depois de descontados os serviços já prestados. Só o retemos quando uma autoridade
        competente o ordenar.
      </p>

      <h2>9. Publicidade</h2>
      <p>
        Os espaços pagos por anunciantes aparecem sempre identificados com a palavra «Publicidade»,
        e os anúncios destacados com o selo «Destaque». O anunciante é responsável pelo conteúdo da
        sua publicidade e por ter as licenças que a lei exige. Não aceitamos publicidade a jogos de
        fortuna ou azar nem a apostas.
      </p>

      <h2>10. Alterações</h2>
      <p>
        Podemos atualizar estes Termos. Avisaremos as alterações importantes no Nhonga ou por SMS
        antes de entrarem em vigor. Continuar a usar o Nhonga depois disso significa que aceita a
        nova versão.
      </p>

      <h2>11. Lei aplicável e litígios</h2>
      <p>
        Estes Termos regem-se pela lei da República de Moçambique. Em caso de litígio, procuraremos
        primeiro uma solução amigável; não sendo possível, se for consumidor pode recorrer ao
        tribunal judicial do seu domicílio; nos restantes casos é competente o Tribunal Judicial da
        Província de Tete. Pode apresentar uma reclamação em <a href="/reclamacoes">Reclamações</a>{' '}
        e também às entidades de defesa do consumidor.
      </p>

      <h2>12. Contactos e identificação</h2>
      <p>
        <strong>{COMPANY.legalName}</strong> · NUIT <Fill value={COMPANY.nuit} blank="número" /> ·
        registo comercial <Fill value={COMPANY.commercialRegistry} blank="número" /> ·
        registo/licença INTIC <Fill value={COMPANY.intic} blank="número" /> ·{' '}
        <Fill value={COMPANY.address} blank="morada" />, {COMPANY.city} · email{' '}
        <strong>{COMPANY.email}</strong> · WhatsApp <strong>{COMPANY.phone}</strong>
      </p>
    </LegalPage>
  );
}
