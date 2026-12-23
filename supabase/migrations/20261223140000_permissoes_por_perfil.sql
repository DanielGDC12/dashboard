-- =============================================================================
-- Fase 5.1: permissões por perfil no banco (RLS).
--
--   Perfil        Consultar  Editar rascunho  Publicar
--   Atendimento   sim        não              não
--   Logística     sim        sim              não
--   Gestão        sim        sim              sim
--   Administrador sim        sim              sim   (flag, vale em qualquer perfil)
--
-- Antes, qualquer usuário da whitelist gravava em todas as tabelas do painel.
-- As Server Actions checam o mesmo (src/lib/auth/permissoes.ts); aqui é a defesa
-- para quem chamar a API do Supabase direto com a própria sessão.
-- Service role (callback da IOTA, sincronizações, cargas) não passa por RLS.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Quem pode o quê. Gravar também exige a sessão com o app autenticador (aal2),
--    como a DAL já faz.
-- -----------------------------------------------------------------------------
create or replace function public.pode_editar()
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2' and exists (
    select 1 from public.allowed_users
    where email = lower(auth.jwt() ->> 'email') and active
      and (is_admin or role in ('gestao', 'logistica'))
  );
$$;

create or replace function public.pode_publicar()
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2' and exists (
    select 1 from public.allowed_users
    where email = lower(auth.jwt() ->> 'email') and active
      and (is_admin or role = 'gestao')
  );
$$;

revoke all on function public.pode_editar() from public, anon;
revoke all on function public.pode_publicar() from public, anon;
grant execute on function public.pode_editar() to authenticated;
grant execute on function public.pode_publicar() to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Todas as tabelas: a política única "for all" vira só leitura.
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
    execute format('drop policy if exists %I on public.%I', t || '_leitura', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using ((select public.is_allowed_user()))',
      t || '_leitura', t);
  end loop;
end $$;

-- Cadastro, regras publicadas e cópias da VTEX: só o servidor grava.
revoke insert, update, delete, truncate on
  public.estado, public.cidade, public.zona, public.bairro, public.rua,
  public.regra_entrega, public.regra_entrega_dia, public.sincronizacao,
  public.tabela_frete, public.tabela_frete_faixa_cep
from anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Rascunho: Logística, Gestão e administradores, e só enquanto está em REVISAO.
--    Apagar o rascunho apaga itens e análise em cascata (a cascata não usa RLS).
-- -----------------------------------------------------------------------------
create policy publicacao_criar on public.publicacao
  for insert to authenticated
  with check ((select public.pode_editar()) and status = 'REVISAO');

create policy publicacao_editar on public.publicacao
  for update to authenticated
  using ((select public.pode_editar()) and status = 'REVISAO')
  with check ((select public.pode_editar()) and status = 'REVISAO');

create policy publicacao_descartar on public.publicacao
  for delete to authenticated
  using ((select public.pode_editar()) and status = 'REVISAO');

create policy publicacao_item_editar on public.publicacao_item
  for all to authenticated
  using ((select public.pode_editar())
    and exists (select 1 from public.publicacao p where p.id = publicacao_id and p.status = 'REVISAO'))
  with check ((select public.pode_editar())
    and exists (select 1 from public.publicacao p where p.id = publicacao_id and p.status = 'REVISAO'));

create policy rascunho_alteracao_editar on public.rascunho_alteracao
  for all to authenticated
  using ((select public.pode_editar()))
  with check ((select public.pode_editar()));

create policy analise_impacto_editar on public.analise_impacto
  for all to authenticated
  using ((select public.pode_editar()))
  with check ((select public.pode_editar()));

create policy impacto_assinatura_editar on public.impacto_assinatura
  for all to authenticated
  using ((select public.pode_editar()))
  with check ((select public.pode_editar()));

-- -----------------------------------------------------------------------------
-- 4. Publicar: Gestão e administradores. Do rascunho ou de uma versão com erro
--    para ENVIADO ou ERRO. SUCESSO só vem do callback da IOTA (service role).
-- -----------------------------------------------------------------------------
create policy publicacao_publicar on public.publicacao
  for update to authenticated
  using ((select public.pode_publicar()) and status in ('REVISAO', 'ERRO'))
  with check ((select public.pode_publicar()) and status in ('ENVIADO', 'ERRO'));

-- Log de envios: quem publica só acrescenta.
create policy publicacao_envio_registrar on public.publicacao_envio
  for insert to authenticated
  with check ((select public.pode_publicar()));
revoke update, delete, truncate on public.publicacao_envio from anon, authenticated;
