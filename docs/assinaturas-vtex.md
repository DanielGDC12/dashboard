# Assinaturas: leitura da VTEX sem dados pessoais

> Decisão de 08/12/2026: o painel **não gere assinaturas**. Ele só **lê** as assinaturas da VTEX para
> calcular o impacto das mudanças de frete e alimentar os KPIs, e só **publica regras de frete** (Iota.Hub).
> A leitura é um serviço nosso; o Iota.Hub não participa.

## O que é gravado (`public.assinatura`)

| Coluna | Origem na VTEX | Uso no painel |
|---|---|---|
| `vtex_subscription_id` | `id` | Referência para o Atendimento achar a assinatura no admin da VTEX |
| `status` | `status` (ACTIVE, PAUSED, CANCELED, EXPIRED, MISSING → ATIVA, PAUSADA, CANCELADA, EXPIRADA, INCOMPLETA) | Contagens e filtros |
| `plano_id`, `periodicidade`, `intervalo`, `frequencia` | `plan.id`, `plan.frequency` | Tipo de assinatura (Semanal, Quinzenal, Mensal, Outro plano) |
| `dia_entrega` | semanal: `plan.purchaseDay`; demais: dia da semana de `nextPurchaseDate` | Impacto (PULA / DUPLICA / MUDA_DIA) |
| `proximo_ciclo`, `ultimo_ciclo`, `pula_proximo` | `nextPurchaseDate`, `lastPurchaseDate`, `isSkipped` | Entregas da semana, "última" na revisão |
| `tipo_endereco` | `shippingAddress.addressType` | Retirada não tem CEP |
| `cep` | Master Data `AD.postalCode` (pedido com `_fields=postalCode`) | Território |
| `rua_id` | nosso cadastro: a rua com aquele CEP (só se o CEP for de uma rua) | Território e impacto |

**Nunca gravados:** nome, e-mail, telefone, número, complemento, `customerId`, `addressId`, pagamento, itens e preços.
A garantia está em `src/lib/assinaturas/projecao.ts` (o schema lê só esses campos) e no teste
`projecao.test.ts`, que falha se a linha gravada tiver qualquer outro campo ou um dado pessoal.

CEP-8 + ID da assinatura ainda permitem chegar ao cliente pela VTEX: é dado pseudonimizado. Por isso a
tabela é só leitura para os usuários do painel (RLS) e só a sincronização (service role) grava.

## Como funciona (17/12/2026: consulta ao vivo, sem cron)

Por enquanto **não há job**: a aba **Assinaturas** (`/assinaturas`) consulta a VTEX a cada acesso e não
grava nada no banco. O serviço de sincronização (`src/lib/assinaturas/sincronizar.ts`) continua no código
para o job futuro, mas não tem rota nem agendamento.

```
/assinaturas?status=pausadas&pagina=N   (login + MFA do painel)
  └─ consultarAssinaturas()                          src/lib/assinaturas/consulta.ts
       1. 3 páginas de GET /api/rns/pub/subscriptions?status=ACTIVE|PAUSED&size=15 em paralelo (45 por tela)
          + página 1 do outro status, só para o total (cabeçalho x-total-count)
       2. CEP no Master Data AD (só postalCode), por addressName
       3. CEP → ruas do cadastro (vw_regra_efetiva_rua) → bairro/cidade/UF e situação na área (area.ts)
       4. sem rua: região = faixa de CEP das tabelas de frete (faixas-vtex.json); senão o município
```

A tela recebe só `LinhaAssinatura`: ID VTEX, plano, dia, próxima entrega (e se pula), CEP, região e
situação na área (Liberada, Dia fora da regra, Rua fechada, Fora do cadastro, CEP ambíguo, Sem CEP, Retirada).
Nome, e-mail, endereço, pagamento e itens ficam só na memória do servidor durante a requisição e são
descartados pela projeção; nada é logado nem cacheado.

**Comportamento da API conferido em 17/12/2026** (conta grupomantiqueira, pela sessão do admin):
- `size` acima de 15 é ignorado; `x-total-count` traz o total do filtro (30.274 no total; 6.164 ativas e
  4.779 pausadas nesse dia).
- `status` aceita um valor só (repetir vale o primeiro; vírgula dá 400). Por isso Ativas e Pausadas são
  dois filtros.
- A ordem não é estável entre chamadas: a mesma página pode trazer itens diferentes. Na paginação ao vivo
  uma assinatura pode se repetir ou faltar; a tela avisa e omite as repetidas dentro da mesma tela.
  Nenhum parâmetro de ordenação testado (`orderBy`, `sort`, `sortBy`) resolveu.
- O `addressId` da assinatura é o `addressName` do documento AD (15 de 15 casaram assim).
- O app `vtex.subscriptions-graphql@3.24.1` não tem query que liste todas as assinaturas com CEP
  (`customerSubscriptions` é do cliente logado; `subscribers` lista clientes, com dados pessoais).

Filtros por região, situação ou CEP só serão possíveis com o job + banco (hoje cada tela vê 45 assinaturas).

## Configuração

1. **App key na VTEX** (License Manager → papel novo, só com):
   - Subscriptions › ApplicationAccess › **Subscription view only**
   - Dynamic Storage › Dynamic storage generic resources › **Read only documents**

   Atenção: esse recurso da VTEX vale para todas as entidades do Master Data (inclusive CL, de clientes).
   O serviço só consulta `AD` e só pede o `postalCode`, mas a chave em si consegue ler mais: guarde-a só
   na Vercel e não reaproveite em outra integração.
2. **Variáveis** (Vercel e `.env.local`): `VTEX_ACCOUNT`, `VTEX_APP_KEY`, `VTEX_APP_TOKEN`
   (`CRON_SECRET` e `SUPABASE_SECRET_KEY` só quando o job voltar). Opcionais: `VTEX_ENVIRONMENT` (`vtexcommercestable`),
   `VTEX_SYNC_CONCORRENCIA` (3), `VTEX_SYNC_MAX_PAGINAS` (4000), `VTEX_TIMEOUT_MS` (20000).
3. **Migration** `supabase/migrations/20261208120000_assinaturas_sem_dados_pessoais.sql`.

## A validar com a primeira chave real

- Se o `addressId` da assinatura bate com o `addressName` ou com o `id` do documento AD (o serviço tenta os dois).
- Se a loja usa o Profile System (Data Protection Plus): aí o CEP viria mascarado do Master Data e o serviço
  grava `cep` nulo (aparece em "sem CEP" no resumo).
- Formato real do `purchaseDay` semanal (a doc mostra `Sunday`; o serviço aceita inglês e português).
- `purchaseDay` é o dia em que o pedido é **gerado**. O painel trata como dia de entrega, como já fazia; se a
  entrega cair em outro dia (ex.: D+2), ajustar `dia_entrega` na projeção.
- Volume: 15 assinaturas por página. Com 3 páginas em paralelo, ~5 mil assinaturas levam por volta de
  1–2 min; o limite da rota é 300 s (`maxDuration`).

## O que saiu do painel

- `POST subscription/update` do Iota.Hub (e `payload-assinaturas.ts`).
- Checkbox "Confirmo que os assinantes foram avisados", `status_aviso` e a etiqueta "Aviso pendente".
- Tabelas `cliente`, `endereco` e `pedido_ciclo`. As entregas da semana do Território são calculadas pelos
  ciclos do plano (`src/lib/assinaturas/ciclos.ts`).
- Na revisão, a coluna "Cliente · Endereço" virou "Rua · CEP" (rua do nosso cadastro, sem número).
