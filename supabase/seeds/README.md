# Dados do Painel de Entregas: seeds e carga do território

## Arquivos
- `supabase/seeds/tabelas_frete_vtex.sql`: políticas de envio (UF + dia) e faixas de CEP das tabelas de frete da VTEX. Gerado por `scripts/mapa/regioes-cep/tabelas_frete.py`. Reexecutável. No fim, recalcula o cruzamento CEP × política (`public.atualizar_cep_politica()`), se a migration `20261222120000` já estiver aplicada.
- **Território real** (Fase 2): não é mais seed SQL. Com cerca de 123 mil ruas, ele é gravado pelo script `scripts/territorio/carregar-territorio.ts`, que lê o CNEFE 2022 do bucket `cnefe` do Supabase e as faixas da VTEX que já estão no banco. As regras ficam em `src/lib/territorio/gerar.ts`, com testes em `gerar.test.ts`.
- O seed fictício (`der_ficticio.sql`, `gen_seed.py`, `ruas_reais.json`) saiu em 22/12/2026, como previa a decisão de 08/12.

## Ordem para montar um banco
```bash
npx supabase db push --remote                                   # migrations
# SQL Editor: colar supabase/seeds/tabelas_frete_vtex.sql        # políticas e faixas da VTEX
node --env-file=.env scripts/territorio/carregar-territorio.ts              # simula e mostra o resumo
node --env-file=.env scripts/territorio/carregar-territorio.ts --confirmar  # grava o território
```
O script precisa de `NEXT_PUBLIC_SUPABASE_URL` e `SUPABASE_SECRET_KEY` (service role). Se as variáveis estiverem em `.env.local`, use `--env-file=.env.local`.

**`--confirmar` apaga** estados, cidades, bairros, ruas, regras e todas as publicações, rascunhos e análises de impacto, porque todos apontam para o território antigo. As assinaturas ficam e são ligadas de novo às ruas pelo CEP. As sincronizações ficam.

## Como o território é montado
- Fonte: CNEFE 2022. No RJ, entram Rio de Janeiro, Niterói e São Gonçalo. Em SP, entram os 39 municípios da Região Metropolitana. CSVs em `cnefe/2022/<UF>/cnefe2022_<uf>_ruas.csv.gz`, gerados a partir dos zips do IBGE.
- **Uma rua por CEP-8.** O nome é o logradouro com mais endereços no CEP, e o bairro é a localidade do IBGE com mais endereços. `rua.logradouros` guarda quantos nomes o CNEFE tem no CEP. Os nomes vêm sem acento e são gravados só com as iniciais maiúsculas.
- Dias do CEP = dias das políticas ativas **da UF do município** cujas faixas contêm o CEP. Por exemplo, o `22793081` do RJ não ganha a sexta de SP.
- Cidade: ativa se algum CEP tem entrega. Os dias são a combinação mais comum entre as ruas com entrega.
- Bairro: ativo se algum CEP tem entrega. Só tem regra própria quando a combinação mais comum dele difere da cidade; senão, herda a da cidade.
- Rua: ativa se o CEP tem entrega. Só tem regra própria quando os dias do CEP diferem dos do bairro. Rua sem entrega fica fechada.
- Resultado de 21/12/2026: 42 cidades (17 ativas), 5.389 bairros, 122.790 ruas (48.325 com entrega) e 3.954 regras. Os dias efetivos de toda rua liberada batem com os da VTEX.

## Listas de sobra (reconciliação)
- `vw_faixa_vtex_sem_rua`: faixas das políticas ativas sem nenhuma rua do cadastro na mesma UF, como CEPs de grandes usuários ou faixas fora dos municípios carregados.
- `vw_rua_sem_entrega_vtex`: ruas do cadastro cujo CEP não está em nenhuma política ativa da sua UF.

## Conferência com a VTEX depois de uma publicação
O detalhe da versão (`/publicacoes/[id]`) compara os dias do painel com a cópia das tabelas de frete. A API da VTEX não lista a tabela inteira, só responde CEP por CEP. Por isso, depois do resultado da IOTA, o painel consulta só os CEPs das áreas da versão e corrige a cópia neles (`src/lib/frete/leitura-publicacao.ts`, migration `20261223190000`). O cron `/api/cron/conferir-publicacoes` lê as versões que passaram a valer depois e tenta de novo as que falharam. A cópia só muda com a leitura completa.

Teste da chave, só leitura: `node --env-file=.env scripts/frete/testar-leitura-vtex.ts`

## Reimportar as tabelas inteiras
Só é preciso para versões grandes demais para a consulta (o cartão avisa) ou para pegar mudanças feitas direto na VTEX fora das áreas publicadas.
1. Exportar as 11 tabelas de frete da VTEX e substituir os `.xls` em `.dados/tabelas-frete/`, com os mesmos nomes.
2. `python3 scripts/mapa/regioes-cep/tabelas_frete.py`
3. SQL Editor: colar `supabase/seeds/tabelas_frete_vtex.sql`. No fim, ele recalcula o cruzamento CEP × política.

A comparação sai da view `vw_rua_painel_vtex` (migration `20261223150000`); a mesma regra está em `src/lib/territorio/comparacao.ts`.

Convenção: `dia_semana` ISO (1 = segunda … 7 = domingo).
