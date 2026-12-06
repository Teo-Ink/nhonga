# Runbook — Recuperar o estado do Terraform (DR-04)

O estado do Terraform é o mapa entre o código em `infra/terraform` e os
recursos reais na AWS. Sem ele, o Terraform quer criar tudo de novo.

Onde está (criado em `infra/terraform/bootstrap`):

- bucket S3 `nhonga-tfstate-<id da conta>`, região `af-south-1`, com
  **versionamento**, cifra e acesso só por TLS; `prevent_destroy`;
- chaves: `envs/staging/terraform.tfstate`, `envs/production/terraform.tfstate`
  e a do próprio bootstrap;
- tabela DynamoDB `nhonga-tfstate-lock` para o lock.

As versões antigas do estado ficam guardadas durante o prazo definido em
`state_bucket_noncurrent_retention_days` (bootstrap).

Regra para todos os casos: **parar os pipelines primeiro**. Nenhum `apply`
enquanto o estado não estiver confirmado com um `plan` limpo.

## 1. O lock ficou preso

Sintoma: `Error acquiring the state lock`, com um ID, depois de um job
cancelado a meio.

1. Confirmar no GitHub Actions que não há nenhum job de Terraform a correr.
2. `terraform force-unlock <ID>` no directório do ambiente.
3. `terraform plan` e confirmar que não propõe mudanças inesperadas.

## 2. O estado ficou errado ou corrompido

Sintoma: `plan` quer recriar recursos que existem, ou o ficheiro não abre.

1. Listar as versões:
   ```
   aws s3api list-object-versions --bucket nhonga-tfstate-<conta> \
     --prefix envs/staging/terraform.tfstate \
     --query "Versions[].[VersionId,LastModified,Size]" --output table
   ```
2. Descarregar a última versão boa (a anterior ao apply que correu mal) e
   guardar também a actual, para comparação:
   ```
   aws s3api get-object --bucket nhonga-tfstate-<conta> \
     --key envs/staging/terraform.tfstate --version-id <ID> estado-bom.tfstate
   ```
3. Repor: `terraform state push estado-bom.tfstate` (recusa se o `serial` for
   mais baixo; nesse caso, e só depois de confirmar que é mesmo a versão
   certa, `-force`).
4. `terraform plan`. O que aparecer é a diferença real entre essa versão e a
   AWS: recursos criados depois dessa versão têm de ser importados (passo 4).

## 3. O objecto foi apagado

O bucket é versionado: apagar só cria um marcador.

1. `aws s3api list-object-versions … --query "DeleteMarkers"`.
2. Apagar o marcador: `aws s3api delete-object --bucket … --key … --version-id <ID do marcador>`.
3. `terraform plan`.

## 4. Não há nenhuma versão utilizável

Último recurso. O estado reconstrói-se por importação, recurso a recurso.

1. `terraform init` com o backend vazio.
2. Para cada recurso do `plan`, `terraform import <endereço> <id real>`
   (por exemplo `terraform import module.database.aws_db_instance.this nhonga-staging`).
   Começar pelos que não podem ser recriados sem perda: base de dados,
   buckets de média, segredos, zona DNS, certificados.
3. Repetir `plan` até não propor criar nem destruir nada. Só então voltar a
   permitir `apply`.

A password da base de dados é gerada pelo Terraform (`random_password`) e
vive no estado e no segredo `DATABASE_URL`. Se o estado se perder, **não**
deixar o Terraform gerar outra: importar com o valor actual
(`terraform import module.database.random_password.master <valor>`, a partir
do segredo) ou a aplicação perde o acesso à base.

## 5. O bucket inteiro desapareceu

Recriar com o bootstrap (`infra/terraform/bootstrap/README.md`) e seguir o
passo 4. Para reduzir este risco em produção: replicação do bucket para
outra região (fica com a tarefa DR-03).

## Ensaio

Uma vez por semestre, no staging: fazer o passo 2 com a versão actual
(descarregar, `state push` da mesma versão, `plan` limpo) e registar em
`registo-ensaios.md`.
