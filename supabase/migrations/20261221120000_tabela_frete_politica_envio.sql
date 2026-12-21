-- =============================================================================
-- Painel de Entregas · tabela_frete vira a POLÍTICA DE ENVIO da VTEX (Fase 1)
--
-- Cada tabela de frete exportada da VTEX é a tabela de uma política de envio,
-- e cada política entrega num dia da semana numa UF. Para saber os dias de
-- entrega de um CEP, basta ver em quais políticas ele está.
--
--  * vtex_id: ID da política na VTEX. Casar SEMPRE pelo ID exato (os do RJ são
--    quase iguais aos de SP: 11a93e × 11a93e5, 1acc65 × 1acc656 …).
--  * dia_semana (ISO: 1 = segunda … 7 = domingo) = janela de envio + prazo em
--    dias úteis (sábado só conta se `sabado`). Calculado pela rotina diária
--    (src/lib/frete/sincronizar-politicas.ts), não lido do nome do arquivo.
--  * janela_*: janela de envio. Não há cut-off explícito na VTEX: o corte
--    efetivo é janela_fim do janela_dia.
--  * prazo_dias, valor, peso_*: da tabela de frete (TimeCost, AbsoluteMoneyCost,
--    WeightStart/End). O painel só lê: valor, prazo e janela mudam na VTEX.
--  * ativa: só políticas ativas contam para os dias de entrega.
--
-- Carga: supabase/seeds/tabelas_frete_vtex.sql (scripts/mapa/regioes-cep/tabelas_frete.py).
-- =============================================================================

alter table public.tabela_frete
  add column vtex_id         text,
  add column nome            text,
  add column uf              char(2),
  add column dia_semana      smallint,
  add column janela_dia      smallint,
  add column janela_inicio   time,
  add column janela_fim      time,
  add column sabado          boolean not null default false,
  add column prazo_dias      numeric(5,2),
  add column valor           numeric(10,2),
  add column peso_min_g      integer,
  add column peso_max_g      integer,
  add column ativa           boolean not null default true,
  add column sincronizado_em timestamptz,   -- última leitura pela API de logística
  add column aviso           text;          -- o que a última leitura não conseguiu aplicar

-- As 5 tabelas de SP já carregadas (codigo = ID da política). Políticas lidas no
-- admin em 18/12/2026; a rotina diária confere e corrige pela API.
update public.tabela_frete t
set vtex_id = t.codigo, uf = 'SP', dia_semana = v.dia, janela_dia = v.janela,
    janela_inicio = '08:00', janela_fim = '23:59', prazo_dias = 2, valor = 7.90,
    peso_min_g = 1800, peso_max_g = v.peso_max, nome = v.nome
from (values
  ('1acc656', 1, 4, 99999,   'Segunda-feira'),
  ('158ee71', 2, 5, 1000000, 'Terça'),
  ('11a93e5', 3, 1, 1000000, 'Quarta-feira'),
  ('112184c', 4, 2, 1000000, 'Quinta-feira'),
  ('1343abb', 5, 3, 1000000, 'Sexta')
) as v(codigo, dia, janela, peso_max, nome)
where t.codigo = v.codigo;

do $$
begin
  if exists (select 1 from public.tabela_frete where vtex_id is null) then
    raise exception 'tabela_frete tem tabelas fora das 5 políticas de SP conhecidas: %',
      (select string_agg(codigo, ', ') from public.tabela_frete where vtex_id is null);
  end if;
end $$;

alter table public.tabela_frete
  alter column vtex_id    set not null,
  alter column uf         set not null,
  alter column dia_semana set not null,
  add constraint tabela_frete_vtex_id_key unique (vtex_id),
  add constraint tabela_frete_uf_check check (uf ~ '^[A-Z]{2}$'),
  add constraint tabela_frete_dia_semana_check check (dia_semana between 1 and 7),
  add constraint tabela_frete_janela_dia_check check (janela_dia between 1 and 7),
  add constraint tabela_frete_prazo_check check (prazo_dias >= 0),
  add constraint tabela_frete_peso_check check (peso_min_g <= peso_max_g);

-- Uma política ativa por UF + dia (uma inativa pode ficar de histórico).
create unique index tabela_frete_uf_dia_ativa_key on public.tabela_frete (uf, dia_semana) where ativa;

comment on table public.tabela_frete is
  'Política de envio da VTEX (uma tabela de frete): UF + dia de entrega. Faixas em tabela_frete_faixa_cep.';
comment on column public.tabela_frete.codigo is 'Legado: igual a vtex_id.';
comment on column public.tabela_frete.dia_semana is 'Dia de entrega (ISO, 1 = segunda): janela de envio + prazo em dias úteis.';
comment on column public.tabela_frete.janela_dia is 'Dia da janela de envio (ISO). O corte efetivo é janela_fim desse dia.';

-- O CEP tem entrega na VTEX? (está em alguma política ativa)
create or replace function public.cep_tem_entrega_vtex(p_cep text)
returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1
    from public.tabela_frete_faixa_cep f
    join public.tabela_frete t on t.id = f.tabela_frete_id
    where t.ativa
      and regexp_replace(p_cep, '\D', '', 'g') between f.cep_inicio and f.cep_fim
  );
$$;

-- Dias de entrega do CEP na VTEX (ISO, ordenados; vazio = sem entrega).
-- p_uf: só as políticas dessa UF. Use a UF do município do CEP: um CEP do RJ
-- que está numa tabela de SP (ex.: 22793081 na SP Sexta) não ganha o dia de SP.
create or replace function public.dias_entrega_vtex(p_cep text, p_uf text default null)
returns smallint[]
language sql stable security invoker set search_path = '' as $$
  select coalesce(array_agg(distinct t.dia_semana order by t.dia_semana), '{}')::smallint[]
  from public.tabela_frete_faixa_cep f
  join public.tabela_frete t on t.id = f.tabela_frete_id
  where t.ativa
    and (p_uf is null or t.uf = upper(p_uf))
    and regexp_replace(p_cep, '\D', '', 'g') between f.cep_inicio and f.cep_fim;
$$;

grant execute on function public.dias_entrega_vtex(text, text) to authenticated;
