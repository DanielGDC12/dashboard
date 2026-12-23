-- =============================================================================
-- Fase 5.3: edição da cidade (status e dias da cidade e dos bairros).
--
--  1. aplicar_item_publicacao: item DIAS de bairro com
--     valor_novo.segue_regra_cidade = true encerra a regra própria do bairro, que
--     volta a seguir a cidade (como a rua já faz com segue_regra_bairro).
--     O resto da função é igual ao da 20261223130000_callback_iota.sql.
--  2. cidade_ruas_ativas: ruas com status ATIVO por bairro, mesmo com o bairro ou
--     a cidade fechados (territorio_bairros devolve 0 nesses casos).
-- =============================================================================

create or replace function public.aplicar_item_publicacao(p_item_id bigint, p_vigencia date)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  i      public.publicacao_item%rowtype;
  v_old  record;
  v_st   public.status_area;
  v_dias smallint[];
  v_segue boolean;
  v_regra bigint;
begin
  select * into i from public.publicacao_item where id = p_item_id for update;
  if not found then
    raise exception 'Item % da publicação não encontrado.', p_item_id;
  end if;
  if i.status_item = 'SUCESSO' then
    return;
  end if;

  if i.acao in ('ATIVAR', 'INATIVAR') then
    v_st := (case when i.acao = 'ATIVAR' then 'ATIVO' else 'INATIVO' end)::public.status_area;
    if i.entidade_tipo = 'CIDADE' then
      update public.cidade set status = v_st where id = i.entidade_id;
    elsif i.entidade_tipo = 'BAIRRO' then
      update public.bairro set status = v_st where id = i.entidade_id;
    else
      update public.rua set status = v_st where id = i.entidade_id;
    end if;
  else
    -- Encerra (ou apaga) a regra vigente da área.
    for v_old in
      select r.id, r.vigencia_inicio
      from public.regra_entrega r
      where r.nivel = i.entidade_tipo
        and r.vigencia_fim is null
        and case i.entidade_tipo
              when 'CIDADE' then r.cidade_id
              when 'BAIRRO' then r.bairro_id
              else r.rua_id
            end = i.entidade_id
    loop
      if v_old.vigencia_inicio < p_vigencia then
        update public.regra_entrega set vigencia_fim = p_vigencia where id = v_old.id;
      else
        delete from public.regra_entrega where id = v_old.id;
      end if;
    end loop;

    v_segue := case i.entidade_tipo
                 when 'RUA'    then coalesce((i.valor_novo ->> 'segue_regra_bairro')::boolean, false)
                 when 'BAIRRO' then coalesce((i.valor_novo ->> 'segue_regra_cidade')::boolean, false)
                 else false
               end;
    if i.entidade_tipo = 'RUA' then
      update public.rua set segue_regra_bairro = v_segue where id = i.entidade_id;
    end if;

    if not v_segue then
      select coalesce(array_agg(distinct d::smallint order by d::smallint), '{}')
        into v_dias
        from jsonb_array_elements_text(coalesce(i.valor_novo -> 'dias', '[]'::jsonb)) as d;

      insert into public.regra_entrega (nivel, cidade_id, bairro_id, rua_id, publicacao_id, vigencia_inicio)
      values (
        i.entidade_tipo,
        case when i.entidade_tipo = 'CIDADE' then i.entidade_id end,
        case when i.entidade_tipo = 'BAIRRO' then i.entidade_id end,
        case when i.entidade_tipo = 'RUA'    then i.entidade_id end,
        i.publicacao_id,
        p_vigencia
      )
      returning id into v_regra;

      insert into public.regra_entrega_dia (regra_id, dia_semana)
      select v_regra, d from unnest(v_dias) as d where d between 1 and 7;
    end if;
  end if;

  update public.publicacao_item set status_item = 'SUCESSO' where id = p_item_id;
end;
$$;

revoke all on function public.aplicar_item_publicacao(bigint, date) from public, anon, authenticated;
grant execute on function public.aplicar_item_publicacao(bigint, date) to service_role;

-- -----------------------------------------------------------------------------
create or replace function public.cidade_ruas_ativas(p_cidade_id bigint)
returns table (bairro_id bigint, ativas integer)
language sql stable security invoker set search_path = '' as $$
  select ru.bairro_id, count(*)::integer
  from public.rua ru
  join public.bairro b on b.id = ru.bairro_id
  where b.cidade_id = p_cidade_id and ru.status = 'ATIVO'
  group by ru.bairro_id
  order by ru.bairro_id;
$$;

revoke all on function public.cidade_ruas_ativas(bigint) from public, anon;
grant execute on function public.cidade_ruas_ativas(bigint) to authenticated;
