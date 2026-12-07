# Integração Painel ↔ Iota.Hub

Doc da API: https://beta.hub.iotaapp.com.br/app/api-docs?company=6ab16bd5923496078488b33b&baseApiProviderId=6b0dd2c2aa3425dc7cbfb171
(lida em 04/12/2026 — a doc traz só nomes e tipos dos campos, sem exemplos nem valores permitidos)

## API

- **Base URL:** `https://api.hub.iotaapp.com.br/provider/mantiqueira/`
- **Auth:** headers `X-API-Key` e `X-API-Token` (ou query params). Só no servidor.
- **Respostas:** `200 { message }` · `401 { statusCode, message, extraMessage, errorCode }` (ex.: `1005 Invalid API token`) · `500 { message }`

| Endpoint | Para quê |
|---|---|
| `POST freight` | Publicação de regras de frete (áreas e dias) → VTEX |
| `POST subscription/update` | Assinaturas impactadas pela publicação → VTEX, em lotes paginados |

## Fluxo no painel

```
Revisão e publicação (motivo + "assinantes avisados")
  └─ publicarAction()                       src/app/(painel)/publicacoes/actions.ts
       └─ enviarPublicacao()                src/lib/iota/publicar.ts
            1. POST freight                 payload-frete.ts  (publicacao + publicacao_item + analise_impacto)
            2. se 200 → POST subscription/update, 1 lote por vez   payload-assinaturas.ts (impacto_assinatura)
            3. cada chamada → 1 linha em publicacao_envio (endpoint, lote_pagina, payload, status, resposta)
            4. publicacao.status = ENVIADO (tudo aceito) | ERRO
```

`previsualizarAction(id)` monta os payloads sem enviar (útil para conferir e para a tela de revisão).

Migration nova: `supabase/migrations/20261204120000_publicacao_envio_iota.sql` (várias chamadas por tentativa).

## Variáveis de ambiente (`.env.local` / Vercel)

| Variável | Obrigatória | Padrão |
|---|---|---|
| `IOTA_API_KEY`, `IOTA_API_TOKEN` | sim | — |
| `IOTA_API_BASE_URL` | não | base acima |
| `IOTA_CALLBACK_URL` | não | `null` no payload |
| `IOTA_MODO` | não | `REAL` (`SIMULACAO` se o Iota aceitar dry-run) |
| `IOTA_TAMANHO_LOTE` | não | `200` |
| `IOTA_POLITICA_ASSINATURAS`, `IOTA_CANAL_AVISO`, `IOTA_PRAZO_AVISO_DIAS` | não | `AJUSTAR_PROXIMO_CICLO`, `EMAIL`, `7` |

`ambiente` sai de `NEXT_PUBLIC_APP_ENV` (`hlg` → `HLG`, senão `PRODUCAO`).

## Mapeamento DER → contrato

| Contrato | Origem |
|---|---|
| `acao` ATIVAR / DESATIVAR / DEFINIR_DIAS | `acao_alteracao` ATIVAR / INATIVAR / DIAS |
| `dias_entrega` | `dia_semana` ISO 1..7 → `SEG`…`DOM` |
| `alvo.hierarquia` | rua → bairro → zona → cidade (IBGE) → estado |
| `cobertura.faixas_cep` | CEPs das ruas da área, agrupados em faixas contíguas |
| `cobertura.excecoes` | DIAS: ruas com regra própria (e bairros com regra própria, se o alvo é cidade). ATIVAR: ruas INATIVO |
| `resumo.impacto` | última `analise_impacto` + contagem `MUDA_DIA` em `impacto_assinatura` |
| `origem_regra` | item da publicação que decide a rua do assinante (Rua > Bairro > Cidade) |
| `tipo_mudanca` | `impacto_assinatura.tipo` (PULA / DUPLICA / MUDA_DIA) |
| `acao_vtex.campos` | `purchaseDay` (nome do dia em inglês) e `nextPurchaseDate` = próximo dia novo a partir da vigência |
| `chave_idempotencia` | `mtq-frete-{pub}-t{tentativa}` · `mtq-assin-{pub}-a{analise}-p{pagina}-t{tentativa}` |

Exemplos gerados pelo código (dados fictícios da v44): `exemplo-freight.json`, `exemplo-subscription-update.json`.

## A confirmar com o Iota.Hub

1. **Valores permitidos** de `schema_version`, `tipo_evento`, `ambiente`, `modo`, `tipo`, `propagacao`, `politica_assinaturas_ativas`, `tipo_mudanca`, `aviso.canal`, `acao_vtex.operacao`, `excecoes[].motivo` (hoje usamos os valores dos exemplos).
2. **Formato de `dias_entrega` / `dia_assinatura`** (`SEG`…`DOM`? número ISO? nome em inglês?) e de `purchaseDay`.
3. **`publicado_por.usuario_id`** está como `number` na doc; nossos usuários têm id **uuid**. Aceitam string?
4. **`publicacao_origem_id`, `enviado_em`, `aceito_em`** aparecem como `object` na doc — entendemos que é `string | null`.
5. **Callback:** qual o body que chega no `callback_url` (resultado por região/item, falha por CEP)? Precisamos disso para marcar SUCESSO/ERRO e o status de cada `publicacao_item`.
6. **200 síncrono ou assíncrono?** O `message` do 200 indica só "recebido" ou o resultado final na VTEX?
7. **Ordem e lotes:** o `subscription/update` deve esperar o `freight` terminar na VTEX? Tamanho máximo de lote?
8. **Dry-run:** existe `modo` de simulação? E credenciais separadas para HLG?
9. **Idempotência:** a `chave_idempotencia` é respeitada? Reenviar a mesma chave devolve o resultado anterior?

## Pendente no painel

- Tela `/publicacoes` (05 · Revisão e publicação) chamando `publicarAction`.
- Rota de callback, quando o contrato do item 5 vier.
- Testar contra o Iota.Hub com as credenciais (a rede do ambiente de desenvolvimento do Claude não alcança a API nem o Supabase).
