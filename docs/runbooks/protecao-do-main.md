# Protecção do ramo `main` (CI-01)

Desde 7 de Dezembro de 2026 nada entra no `main` sem as verificações do CI a
verde. Decisão do dono: verificações obrigatórias, sem revisão obrigatória
(a equipa é de uma pessoa).

## O que está ligado

- Oito verificações obrigatórias, as que correm em todos os pull requests:
  formato/lint/tipos, testes unitários, ponta a ponta, OpenAPI, segredos e
  auditoria de dependências, Terraform (fmt, validate, scan), imagens, e app
  móvel. A lista exacta está em `docs/audit/ci/branch-protection.json`.
- Vale também para administradores (`enforce_admins`): o dono não consegue
  fazer merge com uma verificação vermelha, nem por engano.
- Sem `push` directo, sem `force push` e sem apagar o ramo.
- O ramo do PR não tem de estar actualizado com o `main` (`strict: false`):
  com uma pessoa só a entregar, obrigaria a refazer cada PR sem ganho.

Não são obrigatórias as verificações que só correm em alguns PRs (planos do
Terraform, análise CodeQL por linguagem): uma verificação obrigatória que não
corre deixa o PR preso para sempre.

## Aplicar ou repor

```
gh api -X PUT repos/Teo-Ink/nhonga/branches/main/protection --input docs/audit/ci/branch-protection.json
```

## Mudar o nome de um job do CI

O nome do job é o nome da verificação. Ao mudar um nome em `ci.yml`, mudar
também em `branch-protection.json` e voltar a aplicar; senão o PR fica à
espera de uma verificação que já não existe.

## Emergência: o CI está avariado e é preciso entregar uma correcção

Só o dono, e só se o próprio CI for o problema (por exemplo, o GitHub Actions
em baixo), não porque uma verificação falhou.

```
gh api -X DELETE repos/Teo-Ink/nhonga/branches/main/protection/enforce_admins
gh pr merge <n> --repo Teo-Ink/nhonga --merge --admin
gh api -X POST repos/Teo-Ink/nhonga/branches/main/protection/enforce_admins
```

Registar em `registo-ensaios.md` o que foi entregue assim e porquê.
