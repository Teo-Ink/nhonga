# Teste de carga no staging (PERF-03)

Mede como o staging responde com visitantes a navegar: pedidos por segundo,
tempo de resposta (p95) e erros. **Só no staging, nunca em produção**, e só
com autorização do dono para cada execução.

## Autorização

O dono autorizou a primeira execução por escrito, na conversa de 7 de
Dezembro de 2026, com este plano. Uma execução diferente (mais carga, mais
tempo, outro alvo) precisa de nova autorização.

## O plano autorizado

| Passo | Carga total        | Duração    |
| ----- | ------------------ | ---------- |
| 1     | 5 páginas/segundo  | 5 minutos  |
| 2     | 20 páginas/segundo | 10 minutos |

Com as rampas entre os passos, cerca de 19 minutos. A mistura é a do plano da
auditoria: 30% início, 20% categoria, 20% anúncio, 30% pesquisa.

- **De onde:** 7 máquinas do GitHub Actions ao mesmo tempo, cada uma com o
  seu endereço, como visitantes diferentes.
- **Sem desligar protecções.** Cada máquina fica abaixo dos limites por
  endereço: 3000 pedidos em 5 minutos na firewall e 1200 chamadas por minuto
  na API. Uma página são 4 a 9 chamadas à API, por isso cada máquina faz no
  máximo 171 páginas por minuto (cerca de 940 chamadas). Se alguma for
  limitada na mesma, o relatório conta-o na coluna "Limited".
- **Pára sozinho** se mais de 5% das páginas falharem.
- **O que não mede:** ficheiros estáticos e imagens (um browser guarda-os
  depois da primeira visita), publicar anúncios e pagamentos.
- **Efeito:** o staging pode ficar lento durante a execução, e os alarmes de
  CPU, tempo de resposta ou erros podem disparar. É esperado.
- **Custo:** cêntimos (tráfego de saída).

O script é `docs/audit/carga/navegacao.k6.js`; o workflow é
`.github/workflows/load-test.yml` (proposta em `docs/audit/ci/`).

## Executar

Só quem tem acesso de escrita ao repositório o pode iniciar. Não fazer deploys
nem reiniciar serviços durante a execução.

1. Ensaio de 30 segundos numa máquina, para provar que tudo funciona:

   ```
   gh workflow run load-test.yml --repo Teo-Ink/nhonga -f confirm=staging -f mode=smoke
   ```

2. A execução completa:

   ```
   gh workflow run load-test.yml --repo Teo-Ink/nhonga -f confirm=staging -f mode=full
   ```

Sem `confirm=staging` nada corre.

## Ler o resultado

- **Do lado de quem visita:** o trabalho "Report" da execução tem uma tabela
  por máquina: pedidos, pedidos por segundo, falhas, 5xx, limitados e p95 por
  passo. Estes tempos incluem a rede entre o GitHub (fora de África) e a
  Cidade do Cabo.
- **Do lado do servidor:** o painel de operações
  (`observabilidade.md`) mostra, para a mesma janela, o tempo de resposta sem
  a rede, a CPU e a memória dos dois serviços e a base de dados.
- Os objectivos do plano da auditoria: p95 abaixo de 1,5 s e menos de 1% de
  erros.

Os resultados de cada execução ficam em `docs/audit/carga/`.

| Data                  | Resultado                                                                                           |
| --------------------- | --------------------------------------------------------------------------------------------------- |
| 8 de Dezembro de 2026 | [5 páginas/s sem falhas; 20 páginas/s satura o serviço web](../audit/carga/2026-12-08-resultado.md) |
