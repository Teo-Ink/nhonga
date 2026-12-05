# Google Play: teste interno da aplicação

Como pôr a aplicação Android nas mãos de testadores através do Google Play, a falar com
staging. O identificador da app é `mz.co.nhonga.app`.

## Antes de começar

- Conta de programador na Play Console com a identidade e os telefones validados (o botão
  "Criar app" só fica activo depois disso).
- Conta Expo com sessão iniciada na máquina (`eas.cmd login`).
- Em Windows, use a Linha de Comandos ou acrescente `.cmd` aos comandos no PowerShell.

## 1. Gerar o build

Na pasta `apps\mobile`:

```
eas.cmd build --profile play-staging --platform android
```

O perfil `play-staging` gera um `.aab` (o formato que o Play exige) que fala com
`https://api-staging.nhonga.co.mz` e aumenta sozinho o número da versão. Na primeira vez o
EAS pergunta se deve criar o projecto e a chave de assinatura: responda que sim. A chave fica
guardada na conta Expo e é reutilizada em todos os builds seguintes.

No fim, o terminal mostra uma ligação para descarregar o `.aab`.

## 2. Primeiro envio, à mão

1. Na Play Console, **Criar app**: nome "Nhonga", app, gratuita.
2. **Testar e lançar → Testes → Teste interno → Criar nova versão**.
3. Carregue o `.aab` descarregado, dê um nome à versão e guarde.
4. No separador **Testadores**, crie uma lista de emails (contas Google) e copie a ligação de
   adesão para lhes enviar.

Os testadores abrem a ligação no telemóvel, aceitam o convite e instalam pela Play Store. Um
teste interno aceita até 100 testadores.

## 3. Envios seguintes

Para enviar sem passar pela consola, crie uma chave de conta de serviço Google e carregue-a no
painel da Expo (Credentials → Android → Service credentials). Depois:

```
eas.cmd build --profile play-staging --platform android --auto-submit
```

A chave é um segredo: não vai para o repositório nem para conversas.

## Antes de publicar para o público

- Com uma conta pessoal criada depois de 13 de novembro de 2023, a Google exige um **teste
  fechado com pelo menos 12 testadores inscritos durante 14 dias seguidos** antes de se poder
  pedir acesso à produção. O teste interno não conta para esse prazo.
- O build de produção usa o perfil `production`, que aponta para `https://api.nhonga.co.mz`.
  Só faz sentido quando a produção existir.
- A ficha da loja pede política de privacidade, declaração de segurança dos dados,
  classificação etária e capturas de ecrã.
