-- =============================================================================
-- Painel de Entregas · cópia diária das assinaturas + filtros da aba Assinaturas
--
-- A aba deixa de consultar a VTEX ao vivo: lê public.assinatura, que o cron
-- diário (/api/cron/sincronizar-assinaturas) atualiza em etapas. Os filtros
-- Plano, Região (faixa de CEP) e Situação se combinam com E, em SQL.
--
-- Depende de 20261208120000 (colunas da assinatura, sincronizacao.resumo) e de
-- 20261217120000 (frequências).
-- =============================================================================

-- Sincronização em etapas: a linha fica EM_ANDAMENTO até a última etapa.
alter type public.status_sincronizacao add value if not exists 'EM_ANDAMENTO';
-- Assinatura que a VTEX não tem mais (404 ao conferir pelo ID). Não apaga a linha:
-- impacto_assinatura aponta para ela.
alter type public.status_assinatura add value if not exists 'EXCLUIDA';

create index if not exists assinatura_status_frequencia_idx on public.assinatura(status, frequencia);
create index if not exists assinatura_sincronizado_idx      on public.assinatura(sincronizado_em);

-- -----------------------------------------------------------------------------
-- Situação de cada assinatura na área. MESMA regra de src/lib/assinaturas/area.ts
-- (situacaoNaArea), calculada na hora: muda junto com as regras do território.
--   RETIRADA          ponto de retirada
--   SEM_CEP           sem CEP válido
--   FORA_DO_CADASTRO  CEP de nenhuma rua
--   CEP_AMBIGUO       CEP de ruas de bairros diferentes, ou de ruas que discordam
--   FECHADA           todas as ruas do CEP fechadas
--   DIA_FORA          ruas abertas, mas o dia da assinatura não está nos dias (ou sem dias)
--   LIBERADA          ruas abertas e o dia está nos dias (sem dia: basta ter dias)
-- -----------------------------------------------------------------------------
create or replace view public.vw_assinatura_area
with (security_invoker = true) as
with por_cep as (
  select
    r.cep,
    count(*)                                                       as ruas,
    count(distinct r.bairro_id)                                    as bairros,
    min(r.rua_id)                                                  as rua_id,
    min(r.bairro_id)                                               as bairro_id,
    count(*) filter (where not r.ativa_efetiva)                    as fechadas,
    count(*) filter (where r.ativa_efetiva and cardinality(r.dias) > 0) as com_dias,
    array[
      count(*) filter (where r.ativa_efetiva and 1 = any (r.dias)),
      count(*) filter (where r.ativa_efetiva and 2 = any (r.dias)),
      count(*) filter (where r.ativa_efetiva and 3 = any (r.dias)),
      count(*) filter (where r.ativa_efetiva and 4 = any (r.dias)),
      count(*) filter (where r.ativa_efetiva and 5 = any (r.dias)),
      count(*) filter (where r.ativa_efetiva and 6 = any (r.dias)),
      count(*) filter (where r.ativa_efetiva and 7 = any (r.dias))
    ]                                                              as liberadas_no_dia
  from public.vw_regra_efetiva_rua r
  group by r.cep
),
base as (
  select
    a.*,
    coalesce(c.ruas, 0)    as ruas,
    coalesce(c.bairros, 0) as bairros,
    c.rua_id               as rua_unica,
    c.bairro_id            as bairro_unico,
    c.fechadas,
    case when a.dia_entrega between 1 and 7 then c.liberadas_no_dia[a.dia_entrega] else c.com_dias end as liberadas
  from public.assinatura a
  left join por_cep c on c.cep = a.cep
)
select
  b.id,
  b.vtex_subscription_id,
  b.status,
  b.frequencia,
  b.dia_entrega,
  b.proximo_ciclo,
  b.pula_proximo,
  b.tipo_endereco,
  b.cep,
  b.sincronizado_em,
  (case
    when b.tipo_endereco = 'pickup' then 'RETIRADA'
    when b.cep is null              then 'SEM_CEP'
    when b.ruas = 0                 then 'FORA_DO_CADASTRO'
    when b.bairros > 1              then 'CEP_AMBIGUO'
    when b.fechadas = b.ruas        then 'FECHADA'
    when b.liberadas = b.ruas       then 'LIBERADA'
    when b.fechadas = 0 and b.liberadas = 0 then 'DIA_FORA'
    else 'CEP_AMBIGUO'
  end)::varchar(20) as situacao,
  case when b.tipo_endereco <> 'pickup' and b.ruas = 1 then b.rua_unica end    as rua_id,
  case when b.tipo_endereco <> 'pickup' and b.bairros = 1 then b.bairro_unico end as bairro_id
from base b;

comment on view public.vw_assinatura_area is
  'Assinatura + situação na área (regra de area.ts) para os filtros da aba Assinaturas. Sem dados pessoais.';

grant select on public.vw_assinatura_area to authenticated;

comment on column public.assinatura.sincronizado_em is
  'Início da sincronização que gravou a linha por último (cron diário).';
