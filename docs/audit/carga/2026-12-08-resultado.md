# Teste de carga no staging: resultado de 8 de Dezembro de 2026 (PERF-03)

Execução `47931393349` do workflow "Load test (staging)", no commit `ba985ff`,
com o plano autorizado em `docs/runbooks/teste-de-carga.md`. Começou às 00:14
(hora de Maputo) e parou sozinha às 00:26.

## Em resumo

- **5 páginas por segundo: sem problemas.** No máximo uma página falhada em
  cerca de 1 500; 95% das páginas em menos de 0,6 s para quem visita.
- **20 páginas por segundo: o staging não aguenta.** O serviço web ficou com a
  CPU a 100% perto das 15 páginas por segundo, as páginas passaram a demorar
  vários segundos e o teste parou ao fim de 6 minutos, quando passou os 5% de
  falhas.
- **O limite está no serviço web**, que desenha cada página no servidor. A API
  e a base de dados ficaram folgadas.
- **O aumento automático de tarefas chegou tarde:** a segunda tarefa web só foi
  pedida depois de o teste acabar.

## O que cada passo mediu

Do lado de quem visita (7 máquinas do GitHub, rede incluída):

| Passo             | Páginas | Falhas | Mediana     | p95           |
| ----------------- | ------- | ------ | ----------- | ------------- |
| 1: 5 por segundo  | ~1 500  | 0 ou 1 | 0,25–0,30 s | 0,47–0,57 s   |
| 2: 20 por segundo | ~4 700  | 324    | 8,8–9,7 s   | 60 s (limite) |

No total: 6 258 páginas, 5,2% de falhas (317 das 324 por esperar 60 s sem resposta),
360 páginas que as máquinas nem chegaram a pedir por já estarem à espera de
outras, e nenhuma limitada pela firewall ou pela API. Os objectivos da
auditoria (p95 abaixo de 1,5 s e menos de 1% de erros) cumprem-se no passo 1 e
não no passo 2.

Do lado do servidor (CloudWatch, por minuto):

| Medida                           | Passo 1     | Passo 2                      |
| -------------------------------- | ----------- | ---------------------------- |
| Pedidos no balanceador           | 300 por min | 800 a 1 120 por min          |
| Tempo de resposta p95            | 0,14–0,28 s | 4 s, depois 11 a 48 s        |
| CPU do serviço web (1 tarefa)    | 31–37%      | 100% (máximo de cada minuto) |
| CPU da API (1 tarefa)            | 14–16%      | 22–32% (máximo 37%)          |
| CPU da base de dados             | 5–6%        | 6–7%                         |
| Ligações à base de dados         | 6–7         | 11                           |
| Erros 5xx do balanceador         | 1           | 74                           |
| Erros 5xx da aplicação           | 0           | 0                            |
| Linhas de erro no registo da API | 0           | 0                            |
| Bloqueados pela firewall         | 0           | 0                            |

## Achados

### PERF-03-A: uma tarefa web aguenta cerca de 14 páginas por segundo

Cada tarefa web tem 0,5 vCPU e desenha no servidor cada página pedida. Com 5
páginas por segundo usa 35% da CPU; a conta dá 100% perto das 14, e foi aí que
saturou. Em produção o mínimo são 2 tarefas (máximo 6): cerca de 10 páginas
por segundo com folga e 28 no limite, antes de aumentar. Dez páginas por
segundo durante um dia inteiro são mais de 800 mil páginas, muito acima do
que um piloto fechado precisa. O risco é um pico repentino, por exemplo uma
campanha na televisão ou nas redes sociais.

### PERF-03-B: o aumento automático demora cerca de 6 minutos

A CPU do serviço web passou os 60% às 00:22. O pedido de uma segunda tarefa
ficou registado às 00:27:57, depois de o teste parar. Uma subida em poucos
minutos não é absorvida.

### PERF-03-C: uma tarefa saturada falha a verificação de saúde

A verificação do balanceador espera 5 s por `/api/health`, que é respondido
pelo mesmo processo que está ocupado a desenhar páginas. A tarefa web foi dada
como não saudável em três dos seis minutos do passo 2 e o balanceador devolveu
74 erros. Com uma só
tarefa, isto agrava a falha em vez de a aliviar.

### O que ficou bem

- A API e a base de dados nunca passaram de 37% e 7% de CPU.
- Nenhuma protecção foi desligada e nenhuma disparou sobre os visitantes.
- O teste parou sozinho, como previsto, e o staging voltou ao normal num
  minuto (página inicial em 1,1 s logo a seguir).
- O alarme `nhonga-staging-alb-elb-5xx` disparou, como esperado.

## O que se propõe

Por ordem de custo, do mais barato para o mais caro:

1. **Guardar por instantes as páginas públicas já desenhadas** (início,
   categoria, anúncio, pesquisa sem sessão), 30 a 60 segundos. Num pico, quase
   todos pedem as mesmas páginas; o servidor desenha cada uma uma vez por
   minuto em vez de uma vez por visita. Sem custo de infra-estrutura. Liga-se
   ao CDN previsto em PERF-02.
2. **Aumentar mais cedo:** pedir a tarefa seguinte aos 45% de CPU em vez de
   60%, e contar também os pedidos por tarefa. Sem custo fixo.
3. **Verificação de saúde mais tolerante no serviço web** (10 s, 4 falhas), para
   uma tarefa lenta não ser retirada a meio de um pico.
4. **Tarefas web de 1 vCPU** em produção, se depois de 1 a 3 ainda for preciso.
   É a única opção com custo mensal; fica para decisão do dono.

Depois de 1 a 3, repetir este mesmo teste no staging (precisa de nova
autorização, por ser uma nova execução).

## Como foi medido

- Script: `docs/audit/carga/navegacao.k6.js`, sem alterações.
- Mistura: 30% início, 20% categoria, 20% anúncio, 30% pesquisa.
- Antes do teste: nada a correr no `main`, um serviço de cada, saúde a 200.
- O ensaio de 30 segundos (execução `47929713593`) correu antes: 6 páginas,
  nenhuma falha.
- Os números do servidor vêm do CloudWatch, minuto a minuto, das 00:11 às
  00:29.

## O que já foi feito (8 de Dezembro)

- **Proposta 2:** o serviço web pede a tarefa seguinte aos 45% de CPU (era 60%).
  O valor passou a ser configurável por serviço (`cpu_target`).
- **Proposta 3:** a verificação de saúde do serviço web espera 10 s e só retira
  a tarefa à quarta falha (80 s no total); a do contentor espera 10 s.
- **Proposta 1 não é possível tal como estava escrita:** cada página leva um
  código de segurança novo por visita (CSP com nonce), por isso a página
  inteira não pode ser guardada e servida a outro visitante. Em vez disso
  reduz-se o trabalho por página (tarefa R4 do roteiro).
