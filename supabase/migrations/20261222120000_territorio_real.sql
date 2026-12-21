-- =============================================================================
-- Painel de Entregas · Território real (Fase 2)
--
-- O território sai do CNEFE 2022 (IBGE) + tabelas de frete da VTEX e é gravado
-- pelo script scripts/territorio/carregar-territorio.ts (service role). Volume:
-- ~123 mil ruas (uma por CEP-8), ~5,4 mil bairros, 42 municípios.
--
-- Esta migration:
--  1. rua ganha os dados do CNEFE (endereços, nº de logradouros no CEP, ponto médio);
--  2. CEP × política da VTEX pré-calculado (mv_cep_politica) para o cruzamento
--     Painel × VTEX sem varrer as faixas a cada consulta;
--  3. listas de sobra para a reconciliação (vw_faixa_vtex_sem_rua, vw_rua_sem_entrega_vtex);
--  4. agregações do Território, da busca e do rascunho em funções (RPC);
--  5. políticas RLS com initplan (is_allowed_user() uma vez por consulta, não por linha);
--  6. funções de carga (só service role).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Rua: dados do CNEFE
-- -----------------------------------------------------------------------------
alter table public.rua
  add column if not exists enderecos   integer,
  add column if not exists logradouros smallint,
  add column if not exists latitude    numeric(9,6),
  add column if not exists longitude   numeric(9,6);

comment on column public.rua.enderecos   is 'Endereços do CNEFE 2022 neste CEP.';
comment on column public.rua.logradouros is 'Logradouros do CNEFE neste CEP (o nome da rua é o que tem mais endereços).';
comment on column public.rua.latitude    is 'Ponto médio dos endereços do CEP (CNEFE).';

-- -----------------------------------------------------------------------------
-- 2. CEP das ruas × políticas da VTEX cujas faixas o contêm
--    Só as faixas: dia, UF e ativa vêm da tabela_frete na hora da consulta, então
--    a sincronização diária das políticas não deixa isto desatualizado. Atualizar
--    (public.atualizar_cep_politica()) quando as faixas ou as ruas mudarem: a
--    carga do território e o seed das tabelas de frete já chamam.
-- -----------------------------------------------------------------------------
create index if not exists tabela_frete_faixa_cep_intervalo_idx on public.tabela_frete_faixa_cep
  using gist (int4range(cast(cep_inicio as integer), cast(cep_fim as integer), '[]'));

create materialized view public.mv_cep_politica as
select c.cep, f.tabela_frete_id
from (select distinct cep from public.rua) c
join public.tabela_frete_faixa_cep f
  on int4range(cast(f.cep_inicio as integer), cast(f.cep_fim as integer), '[]') @> cast(c.cep as integer)
group by c.cep, f.tabela_frete_id;

create unique index mv_cep_politica_uq on public.mv_cep_politica (cep, tabela_frete_id);
create index mv_cep_politica_tabela_idx on public.mv_cep_politica (tabela_frete_id, cep);

comment on materialized view public.mv_cep_politica is
  'CEP das ruas × política (tabela_frete) cujas faixas o contêm. Atualizar com public.atualizar_cep_politica().';

revoke all on public.mv_cep_politica from public, anon;
grant select on public.mv_cep_politica to authenticated, service_role;

create or replace function public.atualizar_cep_politica()
returns void
language plpgsql security definer set search_path = '' as $$
begin
  refresh materialized view public.mv_cep_politica;
end $$;

revoke all on function public.atualizar_cep_politica() from public, anon, authenticated;
grant execute on function public.atualizar_cep_politica() to service_role;

-- Dias de entrega na VTEX de um CEP já pré-calculado, só nas políticas ativas da UF.
create or replace function public.dias_vtex_cep(p_cep text, p_uf text)
returns smallint[]
language sql stable security invoker set search_path = '' as $$
  select coalesce(array_agg(distinct t.dia_semana order by t.dia_semana), '{}')::smallint[]
  from public.mv_cep_politica m
  join public.tabela_frete t on t.id = m.tabela_frete_id
  where m.cep = cast(p_cep as char(8)) and t.ativa and t.uf = cast(upper(p_uf) as char(2));
$$;

-- -----------------------------------------------------------------------------
-- 3. Listas de sobra (reconciliação Painel × VTEX)
-- -----------------------------------------------------------------------------
-- UF de cada rua (rua → bairro → cidade → estado)
create or replace view public.vw_rua_uf
with (security_invoker = true) as
select ru.id as rua_id, ru.bairro_id, b.cidade_id, e.sigla::text as uf, ru.logradouro, ru.cep, ru.status
from public.rua ru
join public.bairro b on b.id = ru.bairro_id
join public.cidade c on c.id = b.cidade_id
join public.estado e on e.id = c.estado_id;

-- Faixas das políticas ativas sem nenhuma rua do cadastro da mesma UF
-- (CEPs de grandes usuários, CEPs avulsos, faixas fora dos municípios carregados).
create or replace view public.vw_faixa_vtex_sem_rua
with (security_invoker = true) as
select t.vtex_id, t.nome, t.uf, t.dia_semana, f.cep_inicio, f.cep_fim,
       cast(f.cep_fim as integer) - cast(f.cep_inicio as integer) + 1 as tamanho
from public.tabela_frete_faixa_cep f
join public.tabela_frete t on t.id = f.tabela_frete_id
where t.ativa
  and not exists (
    select 1
    from public.mv_cep_politica m
    join public.rua ru on ru.cep = m.cep
    join public.bairro b on b.id = ru.bairro_id
    join public.cidade c on c.id = b.cidade_id
    join public.estado e on e.id = c.estado_id
    where m.tabela_frete_id = f.tabela_frete_id
      and m.cep between f.cep_inicio and f.cep_fim
      and e.sigla = t.uf
  );

-- Ruas do cadastro cujo CEP não está em nenhuma política ativa da sua UF.
create or replace view public.vw_rua_sem_entrega_vtex
with (security_invoker = true) as
select r.*
from public.vw_rua_uf r
where not exists (
  select 1 from public.mv_cep_politica m
  join public.tabela_frete t on t.id = m.tabela_frete_id
  where m.cep = r.cep and t.ativa and t.uf = r.uf
);

grant select on public.vw_rua_uf, public.vw_faixa_vtex_sem_rua, public.vw_rua_sem_entrega_vtex to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Agregações (RPC). Todas security invoker: valem as políticas RLS.
-- -----------------------------------------------------------------------------

-- Um registro por bairro: ruas, liberadas, ruas com regra própria, assinantes
-- e assinaturas com dia fora dos dias da rua (mesma regra de DIA_FORA em area.ts).
create or replace function public.territorio_bairros()
returns table (
  bairro_id bigint, cidade_id bigint, zona_id bigint, nome text, status public.status_area,
  ruas integer, liberadas integer, ruas_propria integer, assinantes integer, dia_fora integer
)
language sql stable security invoker set search_path = '' as $$
  with vig_rua as (
    select distinct r.rua_id from public.regra_entrega r
    where r.nivel = 'RUA' and r.vigencia_inicio <= current_date
      and (r.vigencia_fim is null or r.vigencia_fim > current_date)
  ),
  contagem as (
    select ru.bairro_id,
           count(*) as ruas,
           count(*) filter (where ru.status = 'ATIVO') as ativas,
           count(*) filter (where not ru.segue_regra_bairro and v.rua_id is not null) as propria
    from public.rua ru
    left join vig_rua v on v.rua_id = ru.id
    group by ru.bairro_id
  ),
  ass as (
    select v.bairro_id,
           count(*) as assinantes,
           count(*) filter (
             where v.ativa_efetiva
               and (cardinality(coalesce(v.dias, '{}')) = 0
                    or (a.dia_entrega is not null and not (a.dia_entrega = any (v.dias))))
           ) as dia_fora
    from public.assinatura a
    join public.vw_regra_efetiva_rua v on v.rua_id = a.rua_id
    where a.status = 'ATIVA'
    group by v.bairro_id
  )
  select b.id, b.cidade_id, b.zona_id, b.nome::text, b.status,
         coalesce(k.ruas, 0)::integer,
         (case when b.status = 'ATIVO' and c.status = 'ATIVO' and e.status = 'ATIVO' then coalesce(k.ativas, 0) else 0 end)::integer,
         coalesce(k.propria, 0)::integer,
         coalesce(s.assinantes, 0)::integer,
         coalesce(s.dia_fora, 0)::integer
  from public.bairro b
  join public.cidade c on c.id = b.cidade_id
  join public.estado e on e.id = c.estado_id
  left join contagem k on k.bairro_id = b.id
  left join ass s on s.bairro_id = b.id
  order by b.nome, b.id;
$$;

-- Ruas de um bairro com a regra efetiva, os dias na VTEX e os assinantes.
create or replace function public.territorio_ruas(p_bairro_id bigint)
returns table (
  rua_id bigint, logradouro text, cep text, logradouros smallint, enderecos integer,
  status public.status_area, segue_regra_bairro boolean, nivel_origem public.nivel_regra,
  dias smallint[], ativa_efetiva boolean, vtex_dias smallint[], assinantes integer, dia_fora integer,
  latitude numeric, longitude numeric
)
language sql stable security invoker set search_path = '' as $$
  select v.rua_id, v.logradouro::text, v.cep::text, ru.logradouros, ru.enderecos,
         ru.status, ru.segue_regra_bairro, v.nivel_origem,
         v.dias::smallint[], v.ativa_efetiva,
         public.dias_vtex_cep(v.cep, e.sigla),
         coalesce(a.n, 0)::integer, coalesce(a.fora, 0)::integer,
         ru.latitude, ru.longitude
  from public.vw_regra_efetiva_rua v
  join public.rua ru on ru.id = v.rua_id
  join public.cidade c on c.id = v.cidade_id
  join public.estado e on e.id = c.estado_id
  left join lateral (
    select count(*) as n,
           count(*) filter (
             where v.ativa_efetiva
               and (cardinality(coalesce(v.dias, '{}')) = 0
                    or (x.dia_entrega is not null and not (x.dia_entrega = any (v.dias))))
           ) as fora
    from public.assinatura x
    where x.rua_id = v.rua_id and x.status = 'ATIVA'
  ) a on true
  where v.bairro_id = p_bairro_id
  order by v.logradouro, v.cep, v.rua_id;
$$;

-- Mapa: status por CEP-5 das cidades informadas ([liberadas, total] de ruas).
create or replace function public.territorio_cep5(p_cidade_ids bigint[])
returns table (cep5 text, liberadas integer, total integer)
language sql stable security invoker set search_path = '' as $$
  select left(v.cep, 5), count(*) filter (where v.ativa_efetiva)::integer, count(*)::integer
  from public.vw_regra_efetiva_rua v
  where v.cidade_id = any (p_cidade_ids)
  group by 1
  order by 1;
$$;

-- Painel × VTEX: ruas liberadas no painel sem entrega na VTEX, ou fechadas com entrega.
create or replace function public.territorio_divergencias(p_cidade_ids bigint[], p_limite integer default 5000)
returns table (
  rua_id bigint, bairro_id bigint, cidade_id bigint, logradouro text, cep text,
  liberada boolean, vtex boolean, latitude numeric, longitude numeric
)
language sql stable security invoker set search_path = '' as $$
  with cep_vtex as (
    select distinct m.cep, t.uf
    from public.mv_cep_politica m
    join public.tabela_frete t on t.id = m.tabela_frete_id
    where t.ativa
  )
  select v.rua_id, v.bairro_id, v.cidade_id, v.logradouro::text, v.cep::text,
         v.ativa_efetiva, (cv.cep is not null), ru.latitude, ru.longitude
  from public.vw_regra_efetiva_rua v
  join public.rua ru on ru.id = v.rua_id
  join public.cidade c on c.id = v.cidade_id
  join public.estado e on e.id = c.estado_id
  left join cep_vtex cv on cv.cep = v.cep and cv.uf = e.sigla
  where v.cidade_id = any (p_cidade_ids)
    and v.ativa_efetiva <> (cv.cep is not null)
  order by v.cidade_id, v.bairro_id, v.logradouro
  limit p_limite;
$$;

-- Busca do Território: bairros e ruas (nome ou CEP), no escopo informado.
-- p_termo já vem normalizado (minúsculo, sem acento); os nomes do CNEFE não têm acento.
create or replace function public.territorio_buscar(
  p_termo text, p_uf text default null, p_cidade_id bigint default null,
  p_bairro_id bigint default null, p_limite integer default 8
)
returns table (tipo text, id bigint, nome text, cep text, bairro_id bigint, bairro_nome text, cidade_id bigint)
language sql stable security invoker set search_path = '' as $$
  with termo as (
    select lower(p_termo) as t,
           regexp_replace(p_termo, '\D', '', 'g') as d,
           '%' || replace(replace(replace(lower(p_termo), '\', '\\'), '%', '\%'), '_', '\_') || '%' as padrao
  ),
  escopo as (
    select b.id, b.nome::text as nome, b.cidade_id
    from public.bairro b
    join public.cidade c on c.id = b.cidade_id
    join public.estado e on e.id = c.estado_id
    where (p_uf is null or e.sigla = upper(p_uf))
      and (p_cidade_id is null or b.cidade_id = p_cidade_id)
      and (p_bairro_id is null or b.id = p_bairro_id)
  ),
  bairros as (
    select 'BAIRRO'::text as tipo, s.id, s.nome, null::text as cep, s.id as bairro_id, s.nome as bairro_nome, s.cidade_id
    from escopo s, termo
    where p_bairro_id is null and lower(s.nome) like termo.padrao
    order by (position(termo.t in lower(s.nome)) = 1) desc, length(s.nome), s.nome
    limit p_limite
  ),
  ruas as (
    select 'RUA'::text as tipo, ru.id, ru.logradouro::text as nome, ru.cep::text as cep,
           s.id as bairro_id, s.nome as bairro_nome, s.cidade_id
    from public.rua ru
    join escopo s on s.id = ru.bairro_id
    cross join termo
    where lower(ru.logradouro) like termo.padrao
       or (length(termo.d) >= 3 and termo.d = regexp_replace(termo.t, '[\s.-]', '', 'g') and ru.cep like termo.d || '%')
    order by (position(termo.t in lower(ru.logradouro)) = 1 or (termo.d <> '' and ru.cep like termo.d || '%')) desc,
             length(ru.logradouro), ru.logradouro, ru.cep
    limit p_limite
  )
  select * from bairros
  union all
  select * from ruas;
$$;

-- Rascunho: só as ruas que a edição precisa (as dos itens, as dos bairros
-- editados e as que têm assinatura ativa nas cidades tocadas), com a regra
-- própria vigente. Antes, a edição lia todas as ruas das cidades.
create or replace function public.rascunho_ruas(
  p_rua_ids bigint[] default '{}', p_bairro_ids bigint[] default '{}', p_cidade_ids bigint[] default '{}'
)
returns table (id bigint, bairro_id bigint, status public.status_area, segue_regra_bairro boolean, dias smallint[])
language sql stable security invoker set search_path = '' as $$
  with alvo as (
    select ru.id from public.rua ru where ru.id = any (p_rua_ids)
    union
    select ru.id from public.rua ru where ru.bairro_id = any (p_bairro_ids)
    union
    select a.rua_id from public.assinatura a
    join public.rua ru on ru.id = a.rua_id
    join public.bairro b on b.id = ru.bairro_id
    where a.status = 'ATIVA' and b.cidade_id = any (p_cidade_ids)
  ),
  regra as (
    select r.rua_id, array_agg(d.dia_semana order by d.dia_semana)::smallint[] as dias
    from public.regra_entrega r
    join public.regra_entrega_dia d on d.regra_id = r.id
    where r.nivel = 'RUA' and r.rua_id in (select id from alvo)
      and r.vigencia_inicio <= current_date and (r.vigencia_fim is null or r.vigencia_fim > current_date)
    group by r.rua_id
  )
  select ru.id, ru.bairro_id, ru.status, ru.segue_regra_bairro, g.dias
  from public.rua ru
  join alvo on alvo.id = ru.id
  left join regra g on g.rua_id = ru.id
  order by ru.id;
$$;

grant execute on function
  public.dias_vtex_cep(text, text),
  public.territorio_bairros(),
  public.territorio_ruas(bigint),
  public.territorio_cep5(bigint[]),
  public.territorio_divergencias(bigint[], integer),
  public.territorio_buscar(text, text, bigint, bigint, integer),
  public.rascunho_ruas(bigint[], bigint[], bigint[])
to authenticated;

-- -----------------------------------------------------------------------------
-- 5. RLS com initplan: (select public.is_allowed_user()) roda uma vez por
--    consulta. Com ~123 mil ruas, a forma antiga chamava a função por linha.
-- -----------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'estado','cidade','zona','bairro','rua','regra_entrega','regra_entrega_dia',
    'rascunho_alteracao','publicacao','publicacao_item','publicacao_envio','sincronizacao',
    'analise_impacto','impacto_assinatura','tabela_frete','tabela_frete_faixa_cep'
  ] loop
    execute format('drop policy if exists %I on public.%I', t || '_allowed_users', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using ((select public.is_allowed_user())) with check ((select public.is_allowed_user()))',
      t || '_allowed_users', t);
  end loop;
end $$;

drop policy if exists assinatura_leitura on public.assinatura;
create policy assinatura_leitura on public.assinatura
  for select to authenticated using ((select public.is_allowed_user()));

-- -----------------------------------------------------------------------------
-- 6. Carga do território (scripts/territorio/carregar-territorio.ts, service role)
-- -----------------------------------------------------------------------------

-- Apaga o território e tudo o que aponta para ele (publicações, rascunhos,
-- análises de impacto). Assinaturas ficam: só perdem a rua, que a finalização
-- resolve de novo pelo CEP. Sincronizações ficam.
create or replace function public.territorio_limpar_carga()
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_ruas bigint; v_pubs bigint;
begin
  select count(*) into v_ruas from public.rua;
  select count(*) into v_pubs from public.publicacao;
  update public.assinatura set rua_id = null where rua_id is not null;
  truncate table public.impacto_assinatura, public.analise_impacto, public.publicacao_envio,
    public.publicacao_item, public.rascunho_alteracao, public.regra_entrega_dia, public.regra_entrega,
    public.publicacao restart identity;
  delete from public.rua;
  delete from public.bairro;
  delete from public.zona;
  delete from public.cidade;
  delete from public.estado;
  return jsonb_build_object('ruas_apagadas', v_ruas, 'publicacoes_apagadas', v_pubs);
end $$;

-- Acerta as sequences, liga as assinaturas às ruas pelo CEP e recalcula CEP × política.
create or replace function public.territorio_finalizar_carga()
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t text; v_ass bigint;
begin
  foreach t in array array['estado','cidade','zona','bairro','rua','regra_entrega','regra_entrega_dia'] loop
    execute format(
      'select setval(pg_get_serial_sequence(%L, ''id''), coalesce((select max(id) from public.%I), 0) + 1, false)',
      'public.' || t, t);
  end loop;
  with unica as (
    select cep, min(id) as rua_id from public.rua group by cep having count(*) = 1
  )
  update public.assinatura a set rua_id = u.rua_id
  from unica u
  where u.cep = a.cep and a.tipo_endereco <> 'pickup';
  get diagnostics v_ass = row_count;
  refresh materialized view public.mv_cep_politica;
  analyze public.rua;
  analyze public.bairro;
  analyze public.regra_entrega;
  analyze public.regra_entrega_dia;
  return jsonb_build_object(
    'ruas', (select count(*) from public.rua),
    'bairros', (select count(*) from public.bairro),
    'regras', (select count(*) from public.regra_entrega),
    'assinaturas_com_rua', v_ass,
    'cep_politica', (select count(*) from public.mv_cep_politica)
  );
end $$;

revoke all on function public.territorio_limpar_carga() from public, anon, authenticated;
revoke all on function public.territorio_finalizar_carga() from public, anon, authenticated;
grant execute on function public.territorio_limpar_carga() to service_role;
grant execute on function public.territorio_finalizar_carga() to service_role;
