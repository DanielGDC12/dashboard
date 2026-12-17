-- =============================================================================
-- Painel de Entregas · frequências de assinatura aceitas
--
-- A loja só oferece "7 day", "14 day", "21 day", "28 day" e "35 day" (VTEX:
-- periodicity DAILY + interval). O rótulo passa de SEMANAL | QUINZENAL | MENSAL
-- para 7_DIAS … 35_DIAS; qualquer outro plano fica OUTRA.
-- Mesma regra de src/lib/assinaturas/projecao.ts (rotuloFrequencia).
-- Depende de 20261208120000_assinaturas_sem_dados_pessoais.sql.
-- =============================================================================

update public.assinatura
set frequencia = case
  when periodicidade = 'DAILY'  and intervalo in (7, 14, 21, 28, 35) then intervalo || '_DIAS'
  when periodicidade = 'WEEKLY' and intervalo between 1 and 5       then (intervalo * 7) || '_DIAS'
  else 'OUTRA'
end;

alter table public.assinatura
  add constraint assinatura_frequencia_check
  check (frequencia in ('7_DIAS', '14_DIAS', '21_DIAS', '28_DIAS', '35_DIAS', 'OUTRA'));

comment on column public.assinatura.frequencia is
  'Frequência do plano: 7_DIAS | 14_DIAS | 21_DIAS | 28_DIAS | 35_DIAS ("7 day" … "35 day" na VTEX) ou OUTRA.';
