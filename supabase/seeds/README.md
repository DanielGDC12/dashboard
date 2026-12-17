# DER do Painel de Entregas — migration + seed fictício

Baseado na proposta de DER da Iota.Hub (27/10/2026), **sem extensões**. Única adaptação: `perfil`/`usuario` não foram criadas, porque o acesso continua com `allowed_users` + Supabase Auth. Os campos de autor viraram `autor_email`/`usuario_email` (FK para `allowed_users.email`).

## Arquivos
- `supabase/migrations/20261127120000_der_painel_frete.sql`: 18 tabelas, enums, constraints, view `vw_regra_efetiva_rua` e RLS via `public.is_allowed_user()`.
- `supabase/seeds/der_ficticio.sql`: dados fictícios (reexecutável: faz `truncate` das tabelas do DER e insere tudo de novo).
- `supabase/seeds/gen_seed.py`: gerador do seed (determinístico). Ruas e CEPs de São Paulo e Guarulhos são **reais** (CNEFE 2022/IBGE), lidos de `ruas_reais.json`; Niterói continua com nomes e CEPs inventados. Para mudar volumes ou a história, edite e rode `python3 supabase/seeds/gen_seed.py` a partir da raiz do repo.
- `supabase/seeds/extrair_ruas_reais.py`: gera `ruas_reais.json` a partir dos zips do CNEFE por município (`CSV/Municipio/35_SP/3550308_SAO_PAULO.zip` e `3518800_GUARULHOS.zip`): as ruas com mais endereços em cada bairro e o CEP mais comum de cada uma.
- `supabase/seeds/tabelas_frete_vtex.sql`: CEPs de entrega da VTEX (gerado por `scripts/mapa/regioes-cep/tabelas_frete.py`; migration `20261130120000_tabelas_frete_vtex.sql`).

## Como aplicar
```bash
npx supabase db push --remote                     # cria as tabelas
psql "$SUPABASE_DB_URL" -f supabase/seeds/der_ficticio.sql   # carrega os dados no remoto
# local: `npx supabase db reset` já roda seed.sql + seeds/*.sql
```
Também dá para colar o seed no SQL Editor do Supabase (são cerca de 450 KB).

Pré-requisitos (já existem na migration de auth): `public.allowed_users` com `email` único e colunas `full_name`, `role` e `active`, e a função `public.is_allowed_user()`. O seed apaga de `allowed_users` os 3 usuários fictícios (`ana.ribeiro`, `carlos.menezes` e `juliana.prado` `@example.com`) que versões antigas dele criavam.

## O que tem no seed
| Item | Quantidade |
|---|---|
| Estados / cidades / zonas / bairros / ruas | 3 / 3 / 7 / 31 / 347 |
| Assinaturas | 0 (vêm só da VTEX) |
| Regras de entrega (sem publicação de origem) | 8 |
| Publicações / rascunhos / envios / análises de impacto / sincronizações | 0 |

**Geografia:** SP (ativo), RJ (ativo), MG (inativo). São Paulo tem 5 zonas e 21 bairros. Niterói tem 2 regiões e 8 bairros. Guarulhos está inativa.
- Exemplos de cada situação: **Liberado** (Moema, Vila Madalena), **Parcial** (Pinheiros, com 3 ruas inativas), **Fechado** (Butantã, República).
- Ruas com regra própria: Rua Teodoro Sampaio (qua/sex), Rua Cardeal Arcoverde (ter/qui) e uma rua em Moema.

**Sem histórico:** o território entra como cadastro inicial (regras com `publicacao_id` nulo e vigência desde 02/11). Não há versões, rascunho, envios, análises de impacto nem sincronizações; a primeira publicação feita no painel vira a v1. Regras vigentes: São Paulo ter/qui/sáb, Niterói qua/sáb, Itaim Bibi seg/qua/sex, Pinheiros ter/qua/qui/sáb, Moema ter/qua/sex, mais as 3 ruas com regra própria.

**Sem assinaturas (08/12/2026):** só dados reais, trazidos da VTEX pela sincronização (`docs/assinaturas-vtex.md`). Território e regras deste seed continuam sendo de teste até o território real ser carregado a partir das tabelas de frete da VTEX.

**Rodar o seed de novo apaga também as assinaturas sincronizadas** (o `truncate ... cascade` das ruas leva junto). Depois dele, rode a sincronização outra vez.

**Atenção:** rodar o seed num banco que já tem dados apaga tudo das tabelas do DER, inclusive publicações e rascunhos feitos no painel.

Convenção: `dia_semana` ISO (1 = segunda … 7 = domingo). Data de referência: 27/11/2026. A view usa `current_date`, então regras com vigência futura só passam a valer na data.
