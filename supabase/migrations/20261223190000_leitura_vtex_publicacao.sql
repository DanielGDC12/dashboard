-- =============================================================================
-- Leitura das faixas da VTEX nas áreas de cada publicação (Fase 4.3)
--
-- A API da VTEX não lista a tabela de frete inteira: só responde se UM CEP está
-- numa política. Depois de cada publicação, o painel consulta os CEPs das áreas
-- dela nas políticas ativas da UF (src/lib/frete/leitura-publicacao.ts):
--
--  1. leitura_vtex_abrir: monta a lista CEP × política a consultar;
--  2. leitura_vtex_gravar: guarda as respostas à parte (leitura_vtex_cep);
--  3. leitura_vtex_aplicar: só com TODAS as respostas, corrige numa transação a
--     cópia das faixas (tabela_frete_faixa_cep). Leitura incompleta ou com falha
--     nunca chega à cópia.
--
-- A conferência da versão passa a valer com a planilha OU com esta leitura.
-- =============================================================================

create table public.leitura_vtex (
  publicacao_id bigint primary key references public.publicacao(id) on delete cascade,
  status        text not null default 'EM_ANDAMENTO'
                check (status in ('EM_ANDAMENTO', 'CONCLUIDA', 'FALHA', 'GRANDE_DEMAIS')),
  tentativas    integer not null default 1,
  etapas        integer not null default 0,
  iniciada_em   timestamptz not null default now(),
  atualizada_em timestamptz not null default now(),
  valida_em     timestamptz,          -- início da última leitura CONCLUIDA
  ceps          integer not null default 0,
  pares         integer not null default 0,   -- CEP × política
  incluidos     integer,              -- pares que entraram na cópia
  retirados     integer,              -- pares que saíram da cópia
  erro          text
);
comment on table public.leitura_vtex is
  'Leitura na VTEX dos CEPs de uma publicação (uma linha por publicação, a última leitura).';

create table public.leitura_vtex_cep (
  publicacao_id   bigint not null references public.leitura_vtex(publicacao_id) on delete cascade,
  tabela_frete_id bigint not null references public.tabela_frete(id) on delete cascade,
  cep             char(8) not null,
  tem             boolean,            -- null = ainda não consultado
  primary key (publicacao_id, tabela_frete_id, cep)
);
create index leitura_vtex_cep_pendente_idx on public.leitura_vtex_cep (publicacao_id, tabela_frete_id, cep) where tem is null;
comment on table public.leitura_vtex_cep is
  'Respostas da leitura em andamento. Esvaziada quando a leitura é aplicada.';

alter table public.leitura_vtex enable row level security;
alter table public.leitura_vtex_cep enable row level security;
revoke all on public.leitura_vtex, public.leitura_vtex_cep from public, anon, authenticated;
grant select on public.leitura_vtex to authenticated;
grant select, insert, update, delete on public.leitura_vtex, public.leitura_vtex_cep to service_role;
create policy leitura_vtex_leitura on public.leitura_vtex
  for select to authenticated using ((select public.is_allowed_user()));

-- Ruas das áreas de uma publicação (a rua, ou as ruas do bairro ou da cidade).
create or replace function public.publicacao_ruas(p_publicacao_id bigint)
returns table (rua_id bigint)
language sql stable security invoker set search_path = '' as $$
  with itens as (
    select i.entidade_tipo, i.entidade_id from public.publicacao_item i
    where i.publicacao_id = p_publicacao_id
  )
  select i.entidade_id from itens i where i.entidade_tipo = 'RUA'
  union
  select ru.id from public.rua ru
  join itens i on i.entidade_tipo = 'BAIRRO' and i.entidade_id = ru.bairro_id
  union
  select ru.id from public.rua ru
  join public.bairro b on b.id = ru.bairro_id
  join itens i on i.entidade_tipo = 'CIDADE' and i.entidade_id = b.cidade_id;
$$;

-- -----------------------------------------------------------------------------
-- 1. Abre a leitura. { ok, motivo, pares }. p_reiniciar zera as tentativas
--    (callback da IOTA ou pedido de uma pessoa).
-- -----------------------------------------------------------------------------
create or replace function public.leitura_vtex_abrir(p_publicacao_id bigint, p_max_pares integer, p_reiniciar boolean default false)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_status   public.status_publicacao;
  v_vigencia date;
  v_pares    integer;
  v_ceps     integer;
begin
  select p.status, p.aplicar_a_partir_de into v_status, v_vigencia
  from public.publicacao p where p.id = p_publicacao_id;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'Versão não encontrada.');
  end if;
  if v_status not in ('SUCESSO', 'ERRO') or not exists (
    select 1 from public.publicacao_item i where i.publicacao_id = p_publicacao_id and i.status_item = 'SUCESSO'
  ) then
    return jsonb_build_object('ok', false, 'motivo', 'Nada desta versão foi aplicado na VTEX.');
  end if;
  if v_vigencia > (now() at time zone 'America/Sao_Paulo')::date then
    return jsonb_build_object('ok', false, 'motivo', 'Os dias novos desta versão ainda não valem.');
  end if;

  -- Uma leitura por vez. EM_ANDAMENTO parada há mais de 10 min = interrompida.
  insert into public.leitura_vtex as l (publicacao_id) values (p_publicacao_id)
  on conflict (publicacao_id) do update
    set status = 'EM_ANDAMENTO', etapas = 0, iniciada_em = now(), atualizada_em = now(), erro = null,
        tentativas = case when p_reiniciar then 1 else l.tentativas + 1 end
    where l.status <> 'EM_ANDAMENTO' or l.atualizada_em < now() - interval '10 minutes';
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'A consulta à VTEX já está em andamento.');
  end if;

  delete from public.leitura_vtex_cep where publicacao_id = p_publicacao_id;

  select count(*), count(distinct x.cep) into v_pares, v_ceps
  from (
    select distinct r.cep, t.id
    from public.publicacao_ruas(p_publicacao_id) a
    join public.vw_rua_uf r on r.rua_id = a.rua_id
    join public.tabela_frete t on t.ativa and t.uf::text = r.uf
  ) x;
  update public.leitura_vtex set pares = v_pares, ceps = v_ceps where publicacao_id = p_publicacao_id;

  if v_pares = 0 then
    update public.leitura_vtex set status = 'FALHA', erro = 'Nenhuma rua com política de envio ativa nas áreas desta versão.'
    where publicacao_id = p_publicacao_id;
    return jsonb_build_object('ok', false, 'motivo', 'Nenhuma rua com política de envio ativa nas áreas desta versão.');
  end if;
  if v_pares > p_max_pares then
    update public.leitura_vtex set status = 'GRANDE_DEMAIS' where publicacao_id = p_publicacao_id;
    return jsonb_build_object('ok', false, 'motivo', 'A área desta versão é grande demais para consultar CEP por CEP.', 'pares', v_pares);
  end if;

  insert into public.leitura_vtex_cep (publicacao_id, tabela_frete_id, cep)
  select distinct p_publicacao_id, t.id, r.cep
  from public.publicacao_ruas(p_publicacao_id) a
  join public.vw_rua_uf r on r.rua_id = a.rua_id
  join public.tabela_frete t on t.ativa and t.uf::text = r.uf;

  return jsonb_build_object('ok', true, 'pares', v_pares);
end;
$$;

-- -----------------------------------------------------------------------------
-- CEPs de controle: até p_por_politica por política da leitura, FORA das áreas da
-- versão, que a cópia diz ter entrega. Se a VTEX não confirmar nenhum deles, a
-- resposta "sem entrega" não é confiável e a leitura falha.
-- -----------------------------------------------------------------------------
create or replace function public.leitura_vtex_controles(p_publicacao_id bigint, p_por_politica integer default 3)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('vtex_id', t.vtex_id, 'ceps', c.ceps) order by t.id), '[]'::jsonb)
  from public.tabela_frete t
  cross join lateral (
    select coalesce(jsonb_agg(x.cep), '[]'::jsonb) as ceps
    from (
      select m.cep from public.mv_cep_politica m
      where m.tabela_frete_id = t.id
        and not exists (
          select 1 from public.leitura_vtex_cep l
          where l.publicacao_id = p_publicacao_id and l.tabela_frete_id = t.id and l.cep = m.cep
        )
      order by m.cep
      limit p_por_politica
    ) x
  ) c
  where exists (
    select 1 from public.leitura_vtex_cep l where l.publicacao_id = p_publicacao_id and l.tabela_frete_id = t.id
  );
$$;

-- -----------------------------------------------------------------------------
-- 2. Guarda respostas de uma política. p_itens = [{ "cep": "20000000", "tem": true }].
-- -----------------------------------------------------------------------------
create or replace function public.leitura_vtex_gravar(p_publicacao_id bigint, p_tabela_frete_id bigint, p_itens jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.leitura_vtex_cep l set tem = i.tem
  from jsonb_to_recordset(p_itens) as i(cep text, tem boolean)
  where l.publicacao_id = p_publicacao_id and l.tabela_frete_id = p_tabela_frete_id
    and l.cep = cast(i.cep as char(8)) and i.tem is not null;
  update public.leitura_vtex set atualizada_em = now()
  where publicacao_id = p_publicacao_id and status = 'EM_ANDAMENTO';
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Leva a leitura completa para a cópia das faixas. Tudo ou nada.
--    - CEP que saiu: parte as faixas que o contêm em volta dele;
--    - CEP que entrou: ganha uma faixa só dele.
--    Os outros CEPs não mudam. { incluidos, retirados }
-- -----------------------------------------------------------------------------
create or replace function public.leitura_vtex_aplicar(p_publicacao_id bigint)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_par       record;
  v_faixa     record;
  v_cep       integer;
  v_achou     boolean;
  v_incluidos integer := 0;
  v_retirados integer := 0;
begin
  perform 1 from public.leitura_vtex
  where publicacao_id = p_publicacao_id and status = 'EM_ANDAMENTO' for update;
  if not found then
    raise exception 'A leitura da versão % não está em andamento.', p_publicacao_id;
  end if;
  if not exists (select 1 from public.leitura_vtex_cep where publicacao_id = p_publicacao_id)
     or exists (select 1 from public.leitura_vtex_cep where publicacao_id = p_publicacao_id and tem is null) then
    raise exception 'A leitura da versão % está incompleta.', p_publicacao_id;
  end if;

  -- Uma aplicação por vez: duas versões podem mexer na mesma faixa.
  perform pg_advisory_xact_lock(hashtext('leitura_vtex_aplicar'));

  for v_par in
    select l.tabela_frete_id, l.cep from public.leitura_vtex_cep l
    where l.publicacao_id = p_publicacao_id and not l.tem
    order by l.tabela_frete_id, l.cep
  loop
    v_cep := cast(v_par.cep as integer);
    v_achou := false;
    for v_faixa in
      delete from public.tabela_frete_faixa_cep f
      where f.tabela_frete_id = v_par.tabela_frete_id
        and int4range(cast(f.cep_inicio as integer), cast(f.cep_fim as integer), '[]') @> v_cep
      returning cast(f.cep_inicio as integer) as ini, cast(f.cep_fim as integer) as fim
    loop
      v_achou := true;
      insert into public.tabela_frete_faixa_cep (tabela_frete_id, cep_inicio, cep_fim)
      select v_par.tabela_frete_id, lpad(x.ini::text, 8, '0'), lpad(x.fim::text, 8, '0')
      from (values (v_faixa.ini, v_cep - 1), (v_cep + 1, v_faixa.fim)) as x(ini, fim)
      where x.ini <= x.fim
      on conflict (tabela_frete_id, cep_inicio, cep_fim) do nothing;
    end loop;
    if v_achou then v_retirados := v_retirados + 1; end if;
  end loop;

  insert into public.tabela_frete_faixa_cep (tabela_frete_id, cep_inicio, cep_fim)
  select l.tabela_frete_id, l.cep, l.cep
  from public.leitura_vtex_cep l
  where l.publicacao_id = p_publicacao_id and l.tem
    and not exists (
      select 1 from public.tabela_frete_faixa_cep f
      where f.tabela_frete_id = l.tabela_frete_id
        and int4range(cast(f.cep_inicio as integer), cast(f.cep_fim as integer), '[]') @> cast(l.cep as integer)
    );
  get diagnostics v_incluidos = row_count;

  -- CEP × política e o dia de entrega das assinaturas.
  if v_incluidos + v_retirados > 0 then
    perform public.atualizar_cep_politica();
  end if;

  update public.leitura_vtex
  set status = 'CONCLUIDA', valida_em = iniciada_em, atualizada_em = now(), erro = null,
      incluidos = v_incluidos, retirados = v_retirados
  where publicacao_id = p_publicacao_id;
  delete from public.leitura_vtex_cep where publicacao_id = p_publicacao_id;

  return jsonb_build_object('incluidos', v_incluidos, 'retirados', v_retirados);
end;
$$;

-- -----------------------------------------------------------------------------
-- Versões que a rotina diária ainda precisa consultar: já valem, têm resultado da
-- IOTA nos últimos 60 dias e nenhuma leitura concluída depois dele. Até 5 tentativas.
-- -----------------------------------------------------------------------------
create or replace function public.leitura_vtex_pendentes(p_limite integer default 20)
returns bigint[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(x.id order by x.id desc), '{}')
  from (
    select p.id
    from public.publicacao p
    join lateral (
      select max(e.enviado_em) as em from public.publicacao_envio e
      where e.publicacao_id = p.id and e.endpoint = 'callback'
    ) cb on cb.em > now() - interval '60 days'
    left join public.leitura_vtex l on l.publicacao_id = p.id
    where p.status in ('SUCESSO', 'ERRO')
      and exists (select 1 from public.publicacao_item i where i.publicacao_id = p.id and i.status_item = 'SUCESSO')
      and (p.aplicar_a_partir_de is null or p.aplicar_a_partir_de <= (now() at time zone 'America/Sao_Paulo')::date)
      and (l.publicacao_id is null
           or (l.status <> 'GRANDE_DEMAIS' and l.tentativas < 5 and (l.valida_em is null or l.valida_em < cb.em)))
    order by p.id desc
    limit p_limite
  ) x;
$$;

revoke all on function
  public.publicacao_ruas(bigint),
  public.leitura_vtex_abrir(bigint, integer, boolean),
  public.leitura_vtex_controles(bigint, integer),
  public.leitura_vtex_gravar(bigint, bigint, jsonb),
  public.leitura_vtex_aplicar(bigint),
  public.leitura_vtex_pendentes(integer)
from public, anon, authenticated;
grant execute on function
  public.leitura_vtex_abrir(bigint, integer, boolean),
  public.leitura_vtex_controles(bigint, integer),
  public.leitura_vtex_gravar(bigint, bigint, jsonb),
  public.leitura_vtex_aplicar(bigint),
  public.leitura_vtex_pendentes(integer)
to service_role;
grant execute on function public.publicacao_ruas(bigint) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Conferência de uma versão (20261223150000): tabelas_em passa a considerar a
-- leitura da própria versão, e a resposta traz o andamento dela em "leitura".
-- -----------------------------------------------------------------------------
create or replace function public.publicacao_conferencia_vtex(p_publicacao_id bigint, p_limite integer default 50)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  with c as materialized (
    select v.* from public.vw_rua_painel_vtex v
    where v.rua_id in (select a.rua_id from public.publicacao_ruas(p_publicacao_id) a)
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
    -- greatest ignora nulos: sem leitura, vale a importação das planilhas.
    'tabelas_em', greatest(
      (select min(t.importado_em) from public.tabela_frete t
       where t.ativa and t.uf::text in (select c.uf from c)),
      (select l.valida_em from public.leitura_vtex l where l.publicacao_id = p_publicacao_id)
    ),
    'leitura', (
      select jsonb_build_object('status', l.status, 'atualizada_em', l.atualizada_em, 'erro', l.erro)
      from public.leitura_vtex l where l.publicacao_id = p_publicacao_id
    ),
    'ruas', coalesce(
      (select jsonb_agg(to_jsonb(l) order by l.cidade, l.bairro, l.logradouro, l.rua_id) from lista l),
      '[]'::jsonb)
  );
$$;
