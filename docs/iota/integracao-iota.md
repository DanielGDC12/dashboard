# Integração Painel ↔ Iota.Hub (contrato v2, só frete)

Doc da API: https://beta.hub.iotaapp.com.br/app/api-docs?company=6ab16bd5923496078488b33b&baseApiProviderId=6b0dd2c2aa3425dc7cbfb171
(lida em 04/12/2026 e revista em 18/12/2026; a doc traz só nomes e tipos dos campos, sem exemplos nem valores permitidos)

## API

- **Base URL:** `https://api.hub.iotaapp.com.br/provider/mantiqueira/`
- **Auth:** headers `X-API-Key` e `X-API-Token` (ou query params). Só no servidor.
- **Escopo:** só `POST freight`. O endpoint de assinaturas saiu do contrato (o painel não gere assinaturas desde 08/12/2026).
- **Respostas:** `200`, `401` e `500`, todas com o body `{ message }`. O 401 antigo (`statusCode/extraMessage/errorCode`)
  saiu da doc; o parser (`respostaIotaSchema`) lê só `message` e guarda o resto, se vier, para o histórico.
- Pela doc, a API "aplica nas regras de frete da VTEX e devolve o resultado da execução": o 200 pode já ser o
  resultado final. Enquanto isso não for confirmado, o painel marca a publicação como `ENVIADO` (não `SUCESSO`).

| Endpoint | Para quê |
|---|---|
| `POST freight` | Publicação de regras de frete (áreas e dias) → tabelas de frete da VTEX |

## O que o painel muda e o que não muda

O painel decide **só quais CEPs entram em cada política de envio** (cada política = um dia de entrega numa UF).
**Valor, prazo, peso, janela de envio e horário continuam na VTEX**: o contrato não tem esses campos e o painel
não os envia nem altera. Uma linha nova numa tabela de frete deve copiar os parâmetros da própria política.

## Modelo de aplicação (v2, definido pelo painel em 21/12/2026)

A IOTA nos deixou definir valores e formatos; a especificação enviada a ela está no Claude Doc
"Contrato v2 do POST /freight". Resumo:

- Cada item traz `aplicacao_vtex = { faixas_cep, incluir_em: [{vtex_id, dia}], remover_de: [{vtex_id, dia}] }`
  (`src/lib/iota/aplicacao.ts`). É **estado final**: as faixas ficam nas políticas dos dias de `depois` e saem
  das outras políticas ativas da mesma UF. `DESATIVAR` (ou área que fica INATIVO) remove de todas.
- `faixas_cep` de `aplicacao_vtex` já vem sem exceções, sem ruas/bairros que têm item próprio na mesma
  publicação e, quando a área fica liberada, só com ruas liberadas. `cobertura` fica como informação.
- `aplicacao_vtex` descreve só o **resultado esperado**. Como a IOTA chega a ele na VTEX é decisão dela:
  a especificação não prescreve implementação (Daniel, 23/12/2026; o tópico "Como aplicar na VTEX" saiu).
  O bloco fica no payload porque só o painel sabe o recorte final (exceções, itens de rua/bairro, linhas
  repetidas por `seq`) e porque `IOTA_POLITICA_TESTE` funciona reescrevendo as referências dele.
- 200 = recebido (`{ message, protocolo }`); resultado por callback (`X-Callback-Token`), por `item_id`.
- `publicacao_origem_id = { id, tipo } | null`; `usuario_id` = uuid em texto; CEP 8 dígitos; dias `SEG`…`DOM`.
- Idempotência por tentativa (`mtq-frete-{pub}-t{n}`): mesma chave não reaplica.
- Sem HLG: testes em produção com `IOTA_MODO=SIMULACAO` e depois com `IOTA_POLITICA_TESTE=16d9986`
  (todas as referências viram a política inativa de teste).

### Mapa UF + dia → política de envio (VTEX, lido em 18/12/2026)

Fonte de verdade: tabela `tabela_frete` (sincronizada da VTEX pela 1b). O dia sai da janela de envio + prazo, não do nome.
**Casar o `vtex_id` sempre por igualdade**: os IDs do RJ são prefixos dos de SP.

| UF | Dia | `vtex_id` | Política |
|---|---|---|---|
| SP | SEG | `1acc656` | Segunda-feira (SP) |
| SP | TER | `158ee71` | Terça (SP) |
| SP | QUA | `11a93e5` | Quarta-feira (SP) |
| SP | QUI | `112184c` | Quinta-feira (SP) |
| SP | SEX | `1343abb` | Sexta (SP) |
| RJ | SEG | `1acc65` | Segunda RJ |
| RJ | TER | `158ee7` | Terça RJ |
| RJ | QUA | `11a93e` | Quarta RJ |
| RJ | QUI | `112184b` | Quinta RJ |
| RJ | SEX | `1c16cf8` | Sexta RJ |
| RJ | SAB | `1e539e6` | Sábado RJ |

Sem domingo; sábado só no RJ. Para regerar a partir do banco:
`select uf, dia_semana, vtex_id, nome from tabela_frete where ativa order by uf desc, dia_semana;`

## Fluxo no painel

```
Revisão e publicação (motivo)
  └─ publicarAction()                       src/app/(painel)/publicacoes/actions.ts
       └─ enviarPublicacao()                src/lib/iota/publicar.ts
            1. POST freight                 payload-frete.ts  (publicacao + publicacao_item + analise_impacto)
            2. a chamada → 1 linha em publicacao_envio (endpoint, payload, status, resposta)
            3. publicacao.status = ENVIADO (aceito) | ERRO
```

`previsualizarAction(id)` monta o payload sem enviar.

## Variáveis de ambiente (`.env.local` / Vercel)

| Variável | Obrigatória | Padrão |
|---|---|---|
| `IOTA_API_KEY`, `IOTA_API_TOKEN` | sim | — |
| `IOTA_API_BASE_URL` | não | base acima |
| `IOTA_CALLBACK_URL` | não | `null` no payload |
| `IOTA_MODO` | não | `REAL` (`SIMULACAO` se o Iota aceitar dry-run) |
| `IOTA_POLITICA_ASSINATURAS` | não | `NAO_ALTERAR` |
| `IOTA_POLITICA_TESTE` | não | vazio. Em testes: `16d9986` (política inativa de teste) |

`ambiente` sai de `NEXT_PUBLIC_APP_ENV` (`hlg` → `HLG`, senão `PRODUCAO`). Hoje não existe HLG na IOTA.

## Mapeamento DER → contrato

| Contrato | Origem |
|---|---|
| `acao` ATIVAR / DESATIVAR / DEFINIR_DIAS | `acao_alteracao` ATIVAR / INATIVAR / DIAS |
| `dias_entrega` | `dia_semana` ISO 1..7 → `SEG`…`DOM` |
| `alvo.hierarquia` | rua → bairro → zona → cidade (IBGE) → estado |
| `cobertura.faixas_cep` | CEPs das ruas da área, agrupados em faixas contíguas |
| `cobertura.excecoes` | DIAS: ruas com regra própria (e bairros com regra própria, se o alvo é cidade). ATIVAR: ruas INATIVO |
| `resumo.impacto` | última `analise_impacto` + contagem `MUDA_DIA` em `impacto_assinatura` (só informativo) |
| `chave_idempotencia` | `mtq-frete-{pub}-t{tentativa}` |
| `aplicacao_vtex` | `aplicacaoVtex()` com as políticas ativas de `tabela_frete` e as ruas de `gruposPorItem()` (`cobertura.ts`) |

**Um item pode ir em mais de uma linha.** Ao reabrir uma cidade ou um bairro, cada combinação de dias vira uma
linha de `alteracoes`, com o mesmo `item_id` e `seq` diferente. No callback, o item só vale `SUCESSO` se todas as
linhas dele vierem com sucesso. Cada CEP aparece em uma linha só, com o estado final da publicação inteira.

Exemplo gerado pelo código (dados fictícios): `exemplo-freight.json`.

## Reunião com a IOTA (23/12/2026)

- **Lote:** uma versão = um único `POST /freight` com todas as alterações (já era assim).
- **Tipo de evento** (definido por nós): cada alteração leva `evento` = `CREATE` (ATIVAR), `UPDATE`
  (DEFINIR_DIAS) ou `DELETE` (DESATIVAR ou área que fica INATIVO) — `eventoDe()` em `aplicacao.ts`.
  O `tipo_evento` da raiz continua `PUBLICACAO_FRETE` (o lote mistura eventos).
- **Hash único por publicação:** `publicacao.hash` = sha256 de `mtq-frete-{id}` + alterações
  (`hashPublicacao`); igual em todas as tentativas da versão. A IOTA devolve no 200 e no callback; o
  callback com hash diferente do enviado é recusado com 409.
- **Versionamento:** nunca se publica uma versão antiga. "Reprocessar" uma versão com ERRO só vale se
  nenhuma versão mais nova foi enviada (`bloqueioDeReenvio`, no servidor e na tela 07); senão, só
  "Corrigir e reenviar em nova versão". A IOTA recusa (409) `publicacao.id` menor que o último recebido.

## Callback (`POST /api/iota/callback`, Fase 3.4)

- Header `X-Callback-Token` = `IOTA_CALLBACK_TOKEN` (comparado em tempo constante). Rota liberada no `proxy.ts`.
- Corpo validado por `callbackSchema` (`src/lib/iota/callback.ts`); fica no histórico como `publicacao_envio`
  com `endpoint = 'callback'` (um por tentativa; callback repetido sobrescreve).
- `REAL` da tentativa atual → RPC `aplicar_resultado_publicacao` (migration `20261223130000_callback_iota.sql`):
  itens SUCESSO vão ao cadastro (status da área ou nova `regra_entrega` a partir da vigência enviada; a regra
  anterior é encerrada nessa data), itens ERRO são marcados, e a publicação fecha em `SUCESSO` (todos ok) ou
  `ERRO` (parcial ou total, com "Corrigir e reenviar"). Repetir não reaplica.
- `SIMULACAO` → só registra; a publicação volta a `REVISAO` (se não houver outra em revisão).
- Callback de tentativa antiga → só registra.

## Em aberto

- A IOTA confirmar que implementa o contrato v2 (callback, `hash`, `409`, `SIMULACAO`) e o prazo.
- Definir `IOTA_CALLBACK_URL` e `IOTA_CALLBACK_TOKEN` na Vercel e passar o token à IOTA.

## Pendente no painel (Fase 3)

- Teste em produção (sem HLG): `SIMULACAO`, depois `IOTA_POLITICA_TESTE=16d9986` com `DEFINIR_DIAS` numa rua, num bairro e um `DESATIVAR`.
