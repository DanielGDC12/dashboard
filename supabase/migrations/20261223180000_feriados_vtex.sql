-- =============================================================================
-- Painel de Entregas · feriados cadastrados na VTEX
--
-- Cópia de GET /api/logistics/pvt/configuration/holidays, feita pela rotina diária
-- (src/lib/feriados/sincronizar-feriados.ts). Na VTEX, o feriado não conta como dia
-- útil para as políticas que não entregam em feriado: a entrega vai para o próximo
-- dia útil. A previsão do painel usa a mesma lista para prever o mesmo que a loja.
--
--  * feriado: uma linha por data (um feriado de vários dias vira várias linhas).
--  * feriado_leitura: uma linha só, com a última leitura boa e a última falha.
--  * tabela_frete.entrega_feriado: a política entrega em feriado (a data não a adia).
-- =============================================================================

create table public.feriado (
  data            date primary key,
  nome            text not null,
  sincronizado_em timestamptz not null default now()
);

create table public.feriado_leitura (
  unica    boolean primary key default true check (unica),
  lido_em  timestamptz,
  falha_em timestamptz,
  erro     text
);
insert into public.feriado_leitura (unica) values (true);

alter table public.tabela_frete
  add column entrega_feriado boolean not null default false;

comment on table public.feriado is 'Feriados cadastrados na VTEX (cópia diária). Só o servidor grava.';
comment on table public.feriado_leitura is 'Última leitura dos feriados na VTEX (linha única).';
comment on column public.tabela_frete.entrega_feriado is
  'A política entrega em feriado (weekendAndHolidays.holiday na VTEX). Falso: o feriado adia a entrega.';

-- Todo usuário do painel lê; só o servidor (service role) grava.
do $$
declare t text;
begin
  foreach t in array array['feriado', 'feriado_leitura'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using ((select public.is_allowed_user()))',
      t || '_leitura', t);
  end loop;
end $$;
