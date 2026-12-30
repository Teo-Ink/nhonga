# Equipa: contas, papéis e registo (SEC-02)

As rotas de operações (reclamações, reembolsos, campanhas, diagnóstico)
pertencem a **pessoas**. Um membro da equipa é uma conta normal do Nhonga —
entra com o código enviado para o telemóvel — a que um administrador deu um
papel. Não há palavra-passe nem segredo partilhado para guardar.

| Papel         | Pode                                                                                                      |
| ------------- | --------------------------------------------------------------------------------------------------------- |
| Apoio         | ver e responder a reclamações; ver pagamentos; ver e terminar campanhas; ver destaques; verificar alertas |
| Finanças      | ver pagamentos e reembolsar; ver campanhas e destaques                                                    |
| Administrador | tudo o que os outros podem, mais gerir a equipa e ver o registo                                           |

A consola está em `/equipa` (por exemplo `https://nhonga.co.mz/equipa`).
Quem não é da equipa vê "Página não encontrada", e a API responde 404 nas
rotas de operações, como se não existissem.

## Criar o primeiro administrador de um ambiente

Faz-se uma vez por ambiente, com o token de arranque (`segredos.md`).

1. A pessoa inicia sessão no site desse ambiente com o seu número (a conta
   tem de existir).
2. Quem tem acesso à AWS corre:

   ```bash
   TOKEN=$(aws secretsmanager get-secret-value --secret-id nhonga-$ENV/ADMIN_API_TOKEN \
     --query SecretString --output text)
   curl -s -X POST https://<api>/v1/staff -H "x-admin-token: $TOKEN" \
     -H 'content-type: application/json' -d '{"phone":"84XXXXXXX","role":"admin"}'
   ```

3. A partir desse momento **o token deixa de funcionar**: a API recusa-o
   enquanto existir um administrador, sem deploy e sem rodar o segredo. Uma
   tentativa de o usar fica nos logs (`Access`, nível WARN).

Dar o papel de administrador a **duas** pessoas logo no início, para a saída
de uma não deixar o ambiente sem ninguém.

## Dar, mudar e retirar acesso

Na consola, separador **Equipa** (só administradores):

- **Dar acesso**: número da pessoa e papel. A pessoa tem de já ter iniciado
  sessão uma vez. Para mudar o papel, dar acesso de novo com o papel novo.
- **Retirar acesso**: tem efeito no pedido seguinte dessa pessoa. A conta
  continua a existir como conta normal.
- O único administrador não se pode retirar nem despromover: primeiro dá o
  papel a outra pessoa.

Quando alguém sai da empresa: retirar o acesso no mesmo dia. Não é preciso
mudar mais nada, porque não havia segredo partilhado.

## Publicidade e destaques

Dois separadores, para os três papéis:

- **Publicidade**: as 200 campanhas mais recentes, com posição, estado, datas,
  preço, vistas, cliques e taxa de cliques. "No ar" quer dizer activa e dentro
  das datas; uma campanha activa cujo fim já passou aparece como "Terminada".
- **Destaques**: os 100 destaques activos mais recentes pagos pelos
  vendedores, com o anúncio, o plano, o valor e as datas.

Servem para responder a um anunciante ("quantas vistas teve?") e para conferir
o que foi pago.

**Terminar uma campanha** (Apoio e Administrador): o botão "Terminar" na linha
da campanha, e depois "Sim, terminar". A campanha sai do site de imediato e
fica na lista como "Terminada", com os números que tinha. Serve para um
anúncio que não devia estar no ar ou para um anunciante que pediu para parar.
Não se pode voltar a pôr no ar: o anunciante reserva outra. Terminar não
devolve dinheiro; se o reembolso for devido, faz-se em Pagamentos
(`reembolsos.md`). Fica no Registo, como tudo o resto.

Os destaques pagos pelos vendedores são só de leitura.

## Registo

Cada chamada a uma rota de operações que foi aceite deixa uma linha em
`staff_audit_log`: quando, quem (conta e papel), que acção, o pedido, o
resultado (código HTTP), o IP e o identificador do pedido. Os parâmetros e o
corpo ficam guardados sem campos que pareçam segredos. A aplicação só
acrescenta linhas; nunca as altera nem apaga.

Ver: consola, separador **Registo** (só administradores). Para pesquisas
mais finas, SQL na base de dados:

```sql
select at, actor_role, actor_user_id, action, path, status
from staff_audit_log
where action = 'Checkout.refund' and at > now() - interval '30 days'
order by at desc;
```

Tentativas recusadas (404) não entram na tabela; ficam nos logs de acesso.

## Se ninguém conseguir entrar

Se o único administrador perder o número e não houver outro:

1. Com acesso à base de dados (ver `backups-restauro.md` para chegar à VPC),
   desactivar a linha: `update staff_member set disabled_at = now() where role = 'admin';`
2. Sem administrador activo, o token de arranque volta a funcionar. Criar o
   novo administrador como em "Criar o primeiro administrador".
3. Registar o que aconteceu em `registo-ensaios.md`.

## O que ainda não está na consola

- Pausar uma campanha publicitária para a retomar depois: só se pode
  terminar.
- Verificar todos os alertas de uma vez (`POST /saved-searches/run` sem
  `id`): a tarefa agendada faz isto; à mão, só pela API.

## Verificação em dois passos (SEC-29)

Quem é da equipa entra com o código por SMS, como toda a gente. Para a consola,
pode (e deve) juntar um segundo passo: um código de uma aplicação de
autenticação (Google Authenticator, Microsoft Authenticator, Authy).

- **Ligar:** em `/equipa`, no cartão «Proteja a sua conta de equipa». Lê-se o
  código QR com a aplicação e confirma-se com um código de 6 algarismos.
- **Depois de ligada:** cada sessão nova pede o código antes de mostrar a
  consola. Vale 12 horas nessa sessão. Sem o código, as rotas de operação
  respondem 403 e a pessoa é tratada como um utilizador comum.
- **Códigos errados:** ao quinto, fica bloqueada 15 minutos.
- **Telemóvel perdido:** outro administrador abre o separador «Equipa» e usa
  «Repor dois passos». Ninguém repõe a sua própria.
- **Só há um administrador e perdeu o telemóvel:** apaga-se a linha dele na
  tabela `staff_second_factor`, na base de dados, com as mesmas cautelas de
  qualquer mudança manual em produção (ver `migracoes.md`). Por isso convém
  haver dois administradores com dois passos ligados.
- **Tornar obrigatória para toda a equipa:** variável `STAFF_2FA=required` na
  API. Quem ainda não ligou é levado a ligar antes de ver a consola. Só ligar
  esta variável depois de todos os administradores terem a sua a funcionar.

A chave de cada pessoa fica na tabela `staff_second_factor` e nenhuma rota a
devolve depois da configuração. A base de dados está cifrada em repouso.
