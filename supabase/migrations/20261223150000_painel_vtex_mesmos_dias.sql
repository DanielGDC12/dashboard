-- =============================================================================
-- Painel × VTEX por dia (Fase 4, itens 4.1 e 4.2)
--
-- Antes a comparação era "tem entrega × não tem". Agora é "mesmos dias": os dias
-- que valem hoje na rua (Rua > Bairro > Cidade) contra os dias das políticas
-- ativas da VTEX que contêm o CEP, na UF da rua.
--
--  1. vw_rua_painel_vtex: uma linha por rua, com os dois lados e a divergência;
--  2. territorio_divergencias_dias: totais e ruas divergentes das cidades (mapa);
--  3. publicacao_conferencia_vtex: o mesmo para as áreas de uma versão publicada.
--
-- As funções devolvem jsonb: os totais contam todas as ruas, mesmo quando a lista
-- é cortada, e o limite de linhas por resposta da API não se aplica.
-- A função antiga territorio_divergencias fica até a versão nova do painel subir.
-- =============================================================================

-- Divergência:
--   SEM_VTEX  liberada no painel, CEP em nenhuma política ativa
--   COM_VTEX  fechada no painel, CEP em alguma política ativa
--   DIAS      liberada e com entrega na VTEX, mas em dias diferentes
--   null      igual dos dois lados
-- Mesma regra em src/lib/territorio/comparacao.ts.
create or replace view public.vw_rua_painel_vtex
with (security_invoker = true) as
with vtex as (
  select m.cep, t.uf, array_agg(distinct t.dia_semana order by t.dia_semana)::smallint[] as dias
  from public.mv_cep_politica m
  join public.tabela_frete t on t.id = m.tabela_frete_id
  where t.ativa
  group by m.cep, t.uf
),
base as (
  select v.rua_id, v.bairro_id, v.cidade_id, e.sigla::text as uf,
         v.logradouro::text as logradouro, v.cep::text as cep,
         v.ativa_efetiva as liberada,
         coalesce(v.dias, '{}')::smallint[] as dias,
         coalesce(x.dias, '{}')::smallint[] as vtex_dias,
         ru.latitude, ru.longitude
  from public.vw_regra_efetiva_rua v
  join public.rua ru on ru.id = v.rua_id
  join public.cidade c on c.id = v.cidade_id
  join public.estado e on e.id = c.estado_id
  left join vtex x on x.cep = v.cep and x.uf = e.sigla
)
select b.*,
       case
         when b.liberada and cardinality(b.vtex_dias) = 0 then 'SEM_VTEX'
         when not b.liberada and cardinality(b.vtex_dias) > 0 then 'COM_VTEX'
         when b.liberada and b.dias <> b.vtex_dias then 'DIAS'
       end as divergencia
from base b;

comment on view public.vw_rua_painel_vtex is
  'Dias de entrega de cada rua no painel × na VTEX (políticas ativas da UF), com o tipo de divergência.';

revoke all on public.vw_rua_painel_vtex from public, anon;
grant select on public.vw_rua_painel_vtex to authenticated, service_role;

-- Ruas divergentes das cidades informadas:
-- { sem_vtex, com_vtex, dias, ruas: [...] } (ruas: no máximo p_limite).
create or replace function public.territorio_divergencias_dias(p_cidade_ids bigint[], p_limite integer default 5000)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  with d as materialized (
    select v.* from public.vw_rua_painel_vtex v
    where v.cidade_id = any (p_cidade_ids) and v.divergencia is not null
  ),
  lista as (
    select d.rua_id, d.bairro_id, d.cidade_id, d.logradouro, d.cep, d.liberada,
           d.dias, d.vtex_dias, d.divergencia, d.latitude, d.longitude
    from d
    order by d.cidade_id, d.bairro_id, d.logradouro, d.rua_id
    limit p_limite
  )
  select jsonb_build_object(
    'sem_vtex', (select count(*) from d where d.divergencia = 'SEM_VTEX'),
    'com_vtex', (select count(*) from d where d.divergencia = 'COM_VTEX'),
    'dias',     (select count(*) from d where d.divergencia = 'DIAS'),
    'ruas', coalesce(
      (select jsonb_agg(to_jsonb(l) order by l.cidade_id, l.bairro_id, l.logradouro, l.rua_id) from lista l),
      '[]'::jsonb)
  );
$$;

-- Conferência de uma versão: todas as ruas das áreas dos itens (a rua, ou as ruas
-- do bairro ou da cidade), com o que vale HOJE no painel.
-- { total, sem_vtex, com_vtex, dias, tabelas_em, ruas: [...] }
-- tabelas_em = importação mais antiga entre as políticas ativas das UFs envolvidas:
-- a cópia das tabelas só reflete a versão se for posterior a ela.
create or replace function public.publicacao_conferencia_vtex(p_publicacao_id bigint, p_limite integer default 50)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  with itens as (
    select i.entidade_tipo, i.entidade_id from public.publicacao_item i
    where i.publicacao_id = p_publicacao_id
  ),
  alvo as (
    select i.entidade_id as rua_id from itens i where i.entidade_tipo = 'RUA'
    union
    select ru.id from public.rua ru
    join itens i on i.entidade_tipo = 'BAIRRO' and i.entidade_id = ru.bairro_id
    union
    select ru.id from public.rua ru
    join public.bairro b on b.id = ru.bairro_id
    join itens i on i.entidade_tipo = 'CIDADE' and i.entidade_id = b.cidade_id
  ),
  c as materialized (
    select v.* from public.vw_rua_painel_vtex v
    where v.rua_id in (select a.rua_id from alvo a)
  ),
  lista as (
    select c.rua_id, c.logradouro, c.cep, c.uf, ci.nome::text as cidade, b.nome::text as bairro,
           c.liberada, c.dias, c.vtex_dias, c.divergencia
    from c
    join public.bairro b on b.id = c.bairro_id
    join public.cidade ci on ci.id = c.cidade_id
    where c.divergencia is not null
    order by ci.nome, b.nome, c.logradouro, c.rua_id
    limit p_limite
  )
  select jsonb_build_object(
    'total',    (select count(*) from c),
    'sem_vtex', (select count(*) from c where c.divergencia = 'SEM_VTEX'),
    'com_vtex', (select count(*) from c where c.divergencia = 'COM_VTEX'),
    'dias',     (select count(*) from c where c.divergencia = 'DIAS'),
    'tabelas_em', (
      select min(t.importado_em) from public.tabela_frete t
      where t.ativa and t.uf::text in (select c.uf from c)
    ),
    'ruas', coalesce(
      (select jsonb_agg(to_jsonb(l) order by l.cidade, l.bairro, l.logradouro, l.rua_id) from lista l),
      '[]'::jsonb)
  );
$$;

revoke all on function
  public.territorio_divergencias_dias(bigint[], integer),
  public.publicacao_conferencia_vtex(bigint, integer)
from public, anon;
grant execute on function
  public.territorio_divergencias_dias(bigint[], integer),
  public.publicacao_conferencia_vtex(bigint, integer)
to authenticated, service_role;
