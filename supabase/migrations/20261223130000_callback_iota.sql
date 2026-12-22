-- Fase 3.4: resultado da IOTA por callback e aplicação no cadastro.
--
-- Contrato v2: o POST /freight responde 200 = recebido; o resultado de cada item
-- chega depois num POST da IOTA em /api/iota/callback. Esta migration:
--  1. aceita 'callback' em publicacao_envio.endpoint (o callback recebido fica no log);
--  2. aplicar_item_publicacao: leva um item publicado com sucesso ao cadastro
--     (status da área ou regra_entrega + dias, com a vigência da publicação);
--  3. aplicar_resultado_publicacao: aplica o resultado inteiro numa transação
--     (itens SUCESSO no cadastro, itens ERRO marcados, status da publicação).

alter table public.publicacao_envio
  drop constraint if exists publicacao_envio_endpoint_check;
alter table public.publicacao_envio
  add constraint publicacao_envio_endpoint_check
  check (endpoint in ('freight', 'subscription/update', 'callback'));

-- -----------------------------------------------------------------------------
-- Um item SUCESSO → cadastro. Idempotente: item já SUCESSO não é reaplicado.
--  - ATIVAR / INATIVAR: muda o status da cidade, bairro ou rua (vale na hora).
--  - DIAS: encerra a regra vigente da área na data da vigência (ou apaga, se ela
--    começaria na mesma data ou depois) e cria a nova regra a partir da vigência.
--    Rua com valor_novo.segue_regra_bairro = true volta a seguir o bairro (sem regra própria).
-- -----------------------------------------------------------------------------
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

    v_segue := i.entidade_tipo = 'RUA' and coalesce((i.valor_novo ->> 'segue_regra_bairro')::boolean, false);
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
-- Resultado do callback. p_itens = [{ "item_id": "101", "status": "SUCESSO" | "ERRO" }].
-- Itens que não vieram ficam como estão (PENDENTE conta como não publicado).
-- Publicação: SUCESSO se todos os itens estão SUCESSO, senão ERRO (parcial ou total).
-- Devolve { status, sucesso, erro, pendente }.
-- -----------------------------------------------------------------------------
create or replace function public.aplicar_resultado_publicacao(p_publicacao_id bigint, p_itens jsonb, p_vigencia date)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_item record;
  v_status public.status_publicacao;
  v_ok int;
  v_erro int;
  v_pend int;
begin
  perform 1 from public.publicacao where id = p_publicacao_id for update;
  if not found then
    raise exception 'Publicação % não encontrada.', p_publicacao_id;
  end if;

  for v_item in
    select (e ->> 'item_id')::bigint as id, upper(e ->> 'status') as status
    from jsonb_array_elements(coalesce(p_itens, '[]'::jsonb)) as e
    order by (e ->> 'seq')::int nulls last, (e ->> 'item_id')::bigint
  loop
    if not exists (select 1 from public.publicacao_item where id = v_item.id and publicacao_id = p_publicacao_id) then
      raise exception 'Item % não pertence à publicação %.', v_item.id, p_publicacao_id;
    end if;
    if v_item.status = 'SUCESSO' then
      perform public.aplicar_item_publicacao(v_item.id, p_vigencia);
    elsif v_item.status = 'ERRO' then
      update public.publicacao_item set status_item = 'ERRO'
      where id = v_item.id and status_item <> 'SUCESSO';
    end if;
  end loop;

  select count(*) filter (where status_item = 'SUCESSO'),
         count(*) filter (where status_item = 'ERRO'),
         count(*) filter (where status_item = 'PENDENTE')
    into v_ok, v_erro, v_pend
    from public.publicacao_item where publicacao_id = p_publicacao_id;

  v_status := (case when v_erro = 0 and v_pend = 0 then 'SUCESSO' else 'ERRO' end)::public.status_publicacao;
  update public.publicacao set status = v_status where id = p_publicacao_id;

  return jsonb_build_object('status', v_status, 'sucesso', v_ok, 'erro', v_erro, 'pendente', v_pend);
end;
$$;

revoke all on function public.aplicar_resultado_publicacao(bigint, jsonb, date) from public, anon, authenticated;
grant execute on function public.aplicar_resultado_publicacao(bigint, jsonb, date) to service_role;
