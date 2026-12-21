-- Dia de entrega real das assinaturas (Fase 2.6).
-- O purchaseDay / próximo ciclo da VTEX é o dia em que o pedido é GERADO, não o dia
-- da entrega. Cada política de envio (tabela_frete) tem a janela (janela_dia) em que o
-- pedido entra e o dia em que é entregue (dia_semana): ex. pedido qui → entrega seg.
--
--  - assinatura.dia_compra: dia ISO (1 = seg … 7 = dom) em que a VTEX gera o pedido
--    (o que a sincronização gravava em dia_entrega até agora).
--  - assinatura.dia_entrega: passa a ser calculado pelo banco (trigger) a partir de
--    dia_compra + políticas ativas que atendem o CEP (mesma UF da rua, se houver).
--    Regra: a política cuja janela é a primeira a partir do dia da compra; empate
--    (duas políticas na mesma janela, ex. qui → sáb e qui → seg) vai para a entrega
--    mais próxima. CEP sem política conhecida usa todas as políticas ativas da UF.

alter table public.assinatura add column if not exists dia_compra smallint
  check (dia_compra between 1 and 7);

comment on column public.assinatura.dia_compra is
  'Dia ISO (1=seg … 7=dom) em que a VTEX gera o pedido. WEEKLY: purchaseDay; demais: dia da semana do próximo ciclo.';
comment on column public.assinatura.dia_entrega is
  'Dia ISO (1=seg … 7=dom) da entrega, calculado pelo banco: dia_compra + janela das políticas de envio que atendem o CEP.';

create or replace function public.dia_entrega_da_compra(p_dia_compra smallint, p_cep text, p_uf text)
returns smallint
language sql stable security definer set search_path = '' as $$
  with pol as (
    select t.dia_semana as d, t.janela_dia as j
    from public.mv_cep_politica m
    join public.tabela_frete t on t.id = m.tabela_frete_id
    where p_cep is not null and m.cep = cast(p_cep as char(8))
      and t.ativa and t.janela_dia is not null
      and (p_uf is null or t.uf = cast(p_uf as char(2)))
  ), geral as (
    select t.dia_semana as d, t.janela_dia as j
    from public.tabela_frete t
    where t.ativa and t.janela_dia is not null
      and (p_uf is null or t.uf = cast(p_uf as char(2)))
  ), usar as (
    select d, j from pol
    union all
    select d, j from geral where not exists (select 1 from pol)
  )
  select d from usar
  where p_dia_compra is not null
  order by (j - p_dia_compra + 7) % 7, (d - j + 7) % 7, d
  limit 1;
$$;

revoke all on function public.dia_entrega_da_compra(smallint, text, text) from public, anon;
grant execute on function public.dia_entrega_da_compra(smallint, text, text) to authenticated, service_role;

create or replace function public.assinatura_calcular_dia_entrega()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_uf text;
begin
  if new.dia_compra is null then
    return new;
  end if;
  if new.rua_id is not null then
    select r.uf into v_uf from public.vw_rua_uf r where r.rua_id = new.rua_id;
  end if;
  new.dia_entrega := coalesce(public.dia_entrega_da_compra(new.dia_compra, new.cep, v_uf), new.dia_compra);
  return new;
end $$;

drop trigger if exists assinatura_dia_entrega on public.assinatura;
create trigger assinatura_dia_entrega
  before insert or update of dia_compra, cep, rua_id on public.assinatura
  for each row execute function public.assinatura_calcular_dia_entrega();

-- Recalcula todas (depois de mudar políticas, faixas ou o território).
create or replace function public.recalcular_dia_entrega()
returns integer
language plpgsql security definer set search_path = '' as $$
declare v integer;
begin
  update public.assinatura a
     set dia_entrega = x.novo
    from (
      select s.id, coalesce(public.dia_entrega_da_compra(s.dia_compra, s.cep, r.uf), s.dia_compra) as novo
      from public.assinatura s
      left join public.vw_rua_uf r on r.rua_id = s.rua_id
      where s.dia_compra is not null
    ) x
   where x.id = a.id and a.dia_entrega is distinct from x.novo;
  get diagnostics v = row_count;
  return v;
end $$;

revoke all on function public.recalcular_dia_entrega() from public, anon, authenticated;
grant execute on function public.recalcular_dia_entrega() to service_role;

-- O que estava em dia_entrega era o dia da compra.
update public.assinatura set dia_compra = dia_entrega where dia_compra is null and dia_entrega is not null;
select public.recalcular_dia_entrega();

-- Atualizar CEP × política também recalcula o dia de entrega.
create or replace function public.atualizar_cep_politica()
returns void
language plpgsql security definer set search_path = '' as $$
begin
  refresh materialized view public.mv_cep_politica;
  perform public.recalcular_dia_entrega();
end $$;

revoke all on function public.atualizar_cep_politica() from public, anon, authenticated;
grant execute on function public.atualizar_cep_politica() to service_role;

-- Fim da carga do território: depois de recalcular CEP × política, recalcula o dia de entrega.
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
  perform public.atualizar_cep_politica();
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

revoke all on function public.territorio_finalizar_carga() from public, anon, authenticated;
grant execute on function public.territorio_finalizar_carga() to service_role;
