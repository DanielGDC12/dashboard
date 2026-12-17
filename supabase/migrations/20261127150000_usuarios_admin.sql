-- =============================================================================
-- Painel de Entregas · Usuários (Figma "10 · Usuários e auditoria")
--
-- Administrador é uma flag separada do perfil (Gestão/Logística/Atendimento).
-- Só administradores convidam, editam, resetam o autenticador e removem.
--
-- "Remover" = revogar acesso: a linha fica (active = false, removed_at) para
-- manter auditoria e autoria de publicações (FKs do DER para allowed_users.email);
-- sessões e app autenticador são apagados. A pessoa pode ser convidada de novo.
-- =============================================================================

alter table public.allowed_users
  add column is_admin   boolean not null default false,
  add column removed_at timestamptz,
  add column removed_by text;

comment on column public.allowed_users.is_admin is
  'Administrador do painel: convida, edita, reseta autenticador e remove usuários.';
comment on column public.allowed_users.removed_at is
  'Quando o acesso foi revogado por um administrador (active = false).';
comment on column public.allowed_users.removed_by is
  'E-mail do administrador que revogou o acesso.';

-- Bootstrap: se ainda não há administrador, o primeiro usuário ativo vira admin.
update public.allowed_users
   set is_admin = true
 where id = (select id from public.allowed_users where active order by created_at limit 1)
   and not exists (select 1 from public.allowed_users where is_admin);

-- ---------------------------------------------------------------------------
-- Nunca ficar sem administrador ativo (rebaixar, desativar ou apagar o último).
-- ---------------------------------------------------------------------------
create or replace function public.ensure_active_admin()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.is_admin and old.active
     and (tg_op = 'DELETE' or not (new.is_admin and new.active)) then
    -- Serializa mudanças de admin para dois rebaixamentos simultâneos não zerarem a lista.
    perform pg_advisory_xact_lock(hashtext('allowed_users_admin'));
    if not exists (
      select 1 from public.allowed_users where id <> old.id and is_admin and active
    ) then
      raise exception 'O painel precisa de pelo menos um administrador ativo.'
        using hint = 'last_admin';
    end if;
  end if;
  return coalesce(new, old);
end $$;

create trigger allowed_users_keep_admin
  before update or delete on public.allowed_users
  for each row execute function public.ensure_active_admin();

-- ---------------------------------------------------------------------------
-- Lista da tela de usuários: whitelist + último acesso + autenticador.
-- Lê auth.users / auth.mfa_factors → só service role.
-- ---------------------------------------------------------------------------
create or replace function public.admin_list_users()
returns table (
  id               uuid,
  email            text,
  full_name        text,
  role             public.user_role,
  is_admin         boolean,
  active           boolean,
  created_at       timestamptz,
  removed_at       timestamptz,
  removed_by       text,
  last_sign_in_at  timestamptz,
  has_totp         boolean
)
language sql stable security definer set search_path = '' as $$
  select a.id, a.email, a.full_name, a.role, a.is_admin, a.active, a.created_at,
         a.removed_at, a.removed_by,
         u.last_sign_in_at,
         exists (
           select 1 from auth.mfa_factors f
            where f.user_id = u.id and f.factor_type = 'totp' and f.status = 'verified'
         )
    from public.allowed_users a
    left join auth.users u on u.email = a.email and u.deleted_at is null
   order by a.active desc, lower(coalesce(a.full_name, a.email));
$$;

revoke all on function public.admin_list_users() from public, anon, authenticated;
grant execute on function public.admin_list_users() to service_role;

-- ---------------------------------------------------------------------------
-- Revoga a autenticação de um e-mail: encerra as sessões (refresh tokens vão
-- em cascata), apaga o app autenticador e os "computadores lembrados".
-- Usado ao remover um usuário e no "Resetar autenticador" (a pessoa volta ao
-- fluxo de primeiro acesso: código por e-mail + cadastro do app).
-- Obs.: um access token já emitido vale até expirar (~1 h); para usuário
-- removido isso não importa, porque a DAL e o RLS checam active a cada requisição.
-- ---------------------------------------------------------------------------
create or replace function public.admin_revoke_user_auth(p_email text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
begin
  select u.id into v_user
    from auth.users u
   where u.email = lower(btrim(p_email)) and u.deleted_at is null
   limit 1;
  if v_user is null then
    return null; -- nunca fez o primeiro acesso: nada a revogar
  end if;

  delete from auth.sessions    where user_id = v_user;
  delete from auth.mfa_factors where user_id = v_user;
  update public.trusted_devices
     set revoked_at = now()
   where user_id = v_user and revoked_at is null;
  return v_user;
end $$;

revoke all on function public.admin_revoke_user_auth(text) from public, anon, authenticated;
grant execute on function public.admin_revoke_user_auth(text) to service_role;
