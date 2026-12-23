# Assinaturas: leitura da VTEX sem dados pessoais

> Decisão de 08/12/2026: o painel **não gere assinaturas**. Ele só **lê** as assinaturas da VTEX para
> calcular o impacto das mudanças de frete e alimentar os KPIs, e só **publica regras de frete** (Iota.Hub).
> A leitura é um serviço nosso; o Iota.Hub não participa.

## O que é gravado (`public.assinatura`)

| Coluna | Origem na VTEX | Uso no painel |
|---|---|---|
| `vtex_subscription_id` | `id` | Referência para o Atendimento achar a assinatura no admin da VTEX |
| `status` | `status` (ACTIVE, PAUSED, CANCELED, EXPIRED, MISSING → ATIVA, PAUSADA, CANCELADA, EXPIRADA, INCOMPLETA); 404 ao conferir → EXCLUIDA | Contagens e filtros |
| `plano_id`, `periodicidade`, `intervalo`, `frequencia` | `plan.id`, `plan.frequency` | Plano: 7_DIAS … 35_DIAS ou OUTRA |
| `dia_entrega` | WEEKLY: `plan.purchaseDay`; demais: dia da semana de `nextPurchaseDate` | Impacto (PULA / DUPLICA / MUDA_DIA) |
| `proximo_ciclo`, `ultimo_ciclo`, `pula_proximo` | `nextPurchaseDate`, `lastPurchaseDate`, `isSkipped` | Entregas da semana, "última" na revisão |
| `tipo_endereco` | `shippingAddress.addressType` | Retirada não tem CEP |
| `cep` | Master Data `AD.postalCode` (pedido com `_fields=postalCode`) | Território e filtro de região |
| `rua_id` | nosso cadastro: a rua com aquele CEP (só se o CEP for de uma rua) | Território e impacto |
| `sincronizado_em` | início da sincronização que gravou a linha | Saber o que veio na última cópia |

**Nunca gravados:** nome, e-mail, telefone, número, complemento, `customerId`, `addressId`, pagamento, itens e preços.
A garantia está em `src/lib/assinaturas/projecao.ts` (o schema lê só esses campos) e no teste
`projecao.test.ts`, que falha se a linha gravada tiver qualquer outro campo ou um dado pessoal.

CEP-8 + ID da assinatura ainda permitem chegar ao cliente pela VTEX: é dado pseudonimizado. Por isso a
tabela é só leitura para os usuários do painel (RLS) e só a sincronização (service role) grava.

## Frequências aceitas (17/12/2026)

A loja só oferece **7 day, 14 day, 21 day, 28 day e 35 day**. A API v3 devolve isso como
`plan.frequency = { periodicity: "DAILY", interval: N }`. `rotuloFrequencia` (`projecao.ts`) converte o plano
em dias (DAILY N = N; WEEKLY N = 7N) e grava `7_DIAS` … `35_DIAS`; qualquer outra coisa vira `OUTRA`.
Lista única em `FREQUENCIAS_DIAS`; rótulos em `FREQUENCIA_LABEL` ("A cada 7 dias" … "Outra frequência").
Migration `20261217120000_frequencias_assinatura.sql` (check em `assinatura.frequencia`).

## Cópia diária (cron) — 17/12/2026

```
Vercel Cron 09:00 UTC (06:00 SP; no Hobby, em algum momento dessa hora)
  └─ GET /api/cron/sincronizar-assinaturas   (Authorization: Bearer CRON_SECRET; o proxy deixa /api/cron/ passar)
       responde 202 e roda uma etapa em after() por até 240 s (maxDuration 300)
       └─ executarEtapa()                                  src/lib/assinaturas/sincronizar.ts
            ACTIVE   páginas de GET /api/rns/pub/subscriptions?status=ACTIVE&size=15 (3 em paralelo)
            PAUSED   idem
                     cada página: CEP no Master Data AD (só postalCode) → rua pelo CEP → projeção → upsert
                     (sincronizado_em = início da sincronização)
            CONFERIR ATIVA/PAUSADA do banco que não vieram na lista: GET /api/rns/pub/subscriptions/{id}
                     (cancelada/expirada atualiza o status; 404 marca EXCLUIDA, sem apagar)
       se não terminou: chama a mesma rota com ?continuar=<id> (próxima etapa)
  public.sincronizacao: uma linha por cópia; EM_ANDAMENTO até o fim; resumo jsonb com o cursor e as contagens
```

- Uma cópia por vez: com uma EM_ANDAMENTO atualizada há menos de 10 min, outra não começa (409). Parada há mais
  que isso, a próxima chamada do cron retoma do cursor (até 12 h depois do início); mais velha vira FALHA
  ("Interrompida") e a cópia recomeça.
- Passagem de etapa (`src/lib/cron/chamar-rota.ts`): chama o domínio de produção (`VERCEL_PROJECT_PRODUCTION_URL`)
  e só depois o endereço da requisição, sem seguir redirecionamento; só o 202 da rota conta como etapa iniciada.
  De 21 a 23/12/2026 as 5 cópias pararam em 240 s: a chamada da etapa 2 recebia uma resposta de sucesso sem a rota rodar.
- As leituras da VTEX param 30 s depois do prazo da etapa (`PrazoEsgotado`): o grupo de páginas é repetido na próxima.
- Limites: `VTEX_SYNC_MAX_ETAPAS` (20), `VTEX_SYNC_MAX_PAGINAS` (4000 por status), `VTEX_SYNC_CONCORRENCIA` (3).
- 404 para todas as assinaturas de um lote de conferência = rota/permissão errada: a cópia falha e nada é marcado.
- A ordem da VTEX é instável, então a varredura pode pular algumas assinaturas. As que já estão no banco são
  conferidas pelo ID; uma nova que for pulada entra na cópia do dia seguinte. `resumo.totalVtex` (x-total-count)
  × `resumo.copiadas` mostra a cobertura.
- Rodar na mão (primeira carga): Vercel → Settings → Cron Jobs → **Run**, ou
  `curl -H "Authorization: Bearer $CRON_SECRET" https://<painel>/api/cron/sincronizar-assinaturas`.

## Aba Assinaturas (`/assinaturas`)

Lê a cópia pela view `vw_assinatura_area` (migration `20261217130000_assinaturas_filtros.sql`), que calcula a
**situação na área** com a mesma regra de `area.ts`, na hora (muda junto com as regras do território).
Conferido num Postgres 16: a view e `situacaoNaArea` deram o mesmo resultado em 2.763 casos.

- **Filtros, todos com E:** status (Ativas/Pausadas) · **Plano** (7 … 35 dias, Outra) · **Região** (CEP inicial e
  final; CEP incompleto vale como começo: `054` = 05400-000 a 05499-999; um lado vazio = faixa aberta) ·
  **Situação** (Liberada, Dia fora da regra, Rua fechada, Fora do cadastro, CEP ambíguo, Sem CEP, Retirada).
  URL: `/assinaturas?status=pausadas&plano=21&cep_de=05400-000&cep_ate=05499-999&situacao=dia_fora&pagina=2`
  (`src/lib/assinaturas/filtros.ts`, testes em `filtros.test.ts`).
- Os contadores de Ativas/Pausadas respeitam os outros filtros. 50 por página, ordem por próxima entrega.
- Avisos: cópia ainda não feita, cópia em andamento, última tentativa com falha (mostra a última que deu certo).
- Colunas: ID VTEX, Plano, Dia, Próxima entrega (+ "Pula"), CEP, Região (bairro do cadastro; senão faixa de CEP
  das tabelas de frete; senão o município), Situação na área.

**Comportamento da API conferido em 17/12/2026** (conta grupomantiqueira, pela sessão do admin):
- `size` acima de 15 é ignorado; `x-total-count` traz o total do filtro (30.274 no total; 6.164 ativas e
  4.779 pausadas nesse dia).
- `status` aceita um valor só (repetir vale o primeiro; vírgula dá 400).
- A ordem não é estável entre chamadas. Nenhum parâmetro de ordenação testado (`orderBy`, `sort`, `sortBy`) resolveu.
- O `addressId` da assinatura é o `addressName` do documento AD (15 de 15 casaram assim).
- O app `vtex.subscriptions-graphql@3.24.1` não tem query que liste todas as assinaturas com CEP. Não usar.

## Configuração

1. **App key na VTEX** (License Manager → papel novo, só com):
   - Subscriptions › ApplicationAccess › **Subscription view only**
   - Dynamic Storage › Dynamic storage generic resources › **Read only documents**

   Atenção: esse recurso da VTEX vale para todas as entidades do Master Data (inclusive CL, de clientes).
   O serviço só consulta `AD` e só pede o `postalCode`, mas a chave em si consegue ler mais: guarde-a só
   na Vercel e não reaproveite em outra integração.
2. **Variáveis** (Vercel e `.env.local`): `VTEX_ACCOUNT`, `VTEX_APP_KEY`, `VTEX_APP_TOKEN`, `CRON_SECRET`
   (string aleatória longa; a Vercel manda no cron), `SUPABASE_SECRET_KEY`. Opcionais: `VTEX_ENVIRONMENT`
   (`vtexcommercestable`), `VTEX_SYNC_CONCORRENCIA` (3), `VTEX_SYNC_MAX_PAGINAS` (4000), `VTEX_SYNC_MAX_ETAPAS` (20),
   `VTEX_TIMEOUT_MS` (20000).
3. **Migrations, nesta ordem:** `20261208120000_assinaturas_sem_dados_pessoais.sql`,
   `20261217120000_frequencias_assinatura.sql`, `20261217130000_assinaturas_filtros.sql`.
4. **Cron:** `vercel.json` (vale a partir do próximo deploy de produção).

## A validar com a primeira cópia real

- Formato da resposta de `GET /api/rns/pub/subscriptions/{id}` (a conferência assume o mesmo item da lista; se vier
  diferente, conta em `invalidas` e a linha fica como estava).
- Tempo por página e quantas etapas a cópia leva (~730 páginas de lista para ~11 mil ativas+pausadas).
- Cobertura: `resumo.copiadas` × `resumo.totalVtex`.
- Se a loja usa o Profile System (Data Protection Plus): aí o CEP viria mascarado do Master Data e o serviço
  grava `cep` nulo (aparece como "Sem CEP").
- `purchaseDay` é o dia em que o pedido é **gerado**. O painel trata como dia de entrega; se a entrega cair em
  outro dia (ex.: D+2), ajustar `dia_entrega` na projeção.

## O que saiu do painel

- `POST subscription/update` do Iota.Hub (e `payload-assinaturas.ts`).
- Checkbox "Confirmo que os assinantes foram avisados", `status_aviso` e a etiqueta "Aviso pendente".
- Tabelas `cliente`, `endereco` e `pedido_ciclo`. As entregas da semana do Território são calculadas pelos
  ciclos do plano (`src/lib/assinaturas/ciclos.ts`).
- Na revisão, a coluna "Cliente · Endereço" virou "Rua · CEP" (rua do nosso cadastro, sem número).
- A consulta ao vivo da aba (`consulta.ts`), trocada pela cópia diária.
