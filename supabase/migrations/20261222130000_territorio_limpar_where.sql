-- O Supabase (pg_safeupdate) recusa DELETE sem WHERE em chamadas pela API.
-- Recria territorio_limpar_carga() com "where true" nos deletes.
-- (TRUNCATE em rua/bairro/cidade não serve: assinatura aponta para rua e o
-- cascade apagaria as assinaturas.)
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
  delete from public.rua where true;
  delete from public.bairro where true;
  delete from public.zona where true;
  delete from public.cidade where true;
  delete from public.estado where true;
  return jsonb_build_object('ruas_apagadas', v_ruas, 'publicacoes_apagadas', v_pubs);
end $$;

revoke all on function public.territorio_limpar_carga() from public, anon, authenticated;
grant execute on function public.territorio_limpar_carga() to service_role;
