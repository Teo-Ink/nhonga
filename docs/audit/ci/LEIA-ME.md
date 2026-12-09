# Propostas de alteração aos workflows

As ferramentas do agente não escrevem em `.github/workflows` (caminho
protegido). Estes ficheiros são versões completas para rever e mover à mão:

| Proposta                 | Substitui                         | O que muda                                                                                                                    |
| ------------------------ | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml.proposta`        | `.github/workflows/ci.yml`        | Postgres 16 como serviço no job de testes, com `TEST_DATABASE_URL` (TEST-02); novo job `mobile` (MOB-01)                      |
| `terraform.yml.proposta` | `.github/workflows/terraform.yml` | `fail-fast: false` no plano: o plano de produção a falhar (sem certificado) deixa de cancelar o de staging                    |
| `deploy.yml.proposta`    | `.github/workflows/deploy.yml`    | Salta o build se a imagem já existir no ECR (DEV-004); `trivy image` a falhar em HIGH/CRITICAL antes do push da API (DSO-003) |

Antes de mover a proposta de CI, o branch `audit/SEC-01-otp-atomico` (que passa
`TEST_DATABASE_URL` pelo Turbo) tem de estar no `main`. Confirmar a versão da
imagem do Trivy (`aquasec/trivy`) e fixá-la por digest quando a mover.

Para aplicar, na raiz do repositório:

```
copy /y docs\audit\ci\ci.yml.proposta .github\workflows\ci.yml
copy /y docs\audit\ci\deploy.yml.proposta .github\workflows\deploy.yml
copy /y docs\audit\ci\terraform.yml.proposta .github\workflows\terraform.yml
```

Desde 7 de Dezembro de 2026 as propostas incluem também: testes de ponta a
ponta e cobertura (CI-02), a app móvel, a construção e análise das imagens em
pull requests que mudem um Dockerfile, o `.dockerignore` ou o lockfile, a
análise da imagem web antes do deploy, e as versões actuais das acções
(`checkout` 7, `setup-node` 7, `pnpm/action-setup` 6, `setup-terraform` 4,
`github-script` 9). O script `apply-ci-proposal.cmd`, na pasta do projecto,
faz a cópia num branch e abre o pull request.

## Produção: site e API (OPS-15, 9 Dez 2026)

`deploy.yml.proposta` passa a construir também a imagem web de produção
(`<sha>-production`, sem a faixa de demonstração) e a pôr o serviço `web` de
produção na nova versão, depois da API. Antes disto o deploy de produção só
actualizava a API. O script `apply-deploy-proposal.cmd`, na pasta do projecto,
copia-a num branch e abre o pull request.

## Teste de carga (PERF-03)

`load-test.yml.proposta` é um workflow novo (`.github/workflows/load-test.yml`),
que só corre quando alguém com acesso de escrita o inicia à mão e escreve
`staging`. O que faz e como se usa está em `docs/runbooks/teste-de-carga.md`.
O script `apply-load-test-workflow.cmd`, na pasta do projecto, copia-o num
branch e abre o pull request.
