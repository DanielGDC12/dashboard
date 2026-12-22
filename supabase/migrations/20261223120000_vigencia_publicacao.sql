-- Fase 3.6: o impacto acompanha a vigência escolhida na publicação.
--
--  - publicacao.aplicar_a_partir_de: data escolhida em "Quando passa a valer" (05 · Revisão).
--    Vai no payload do Iota.Hub (vigencia.aplicar_a_partir_de). Nula = hoje.
--  - analise_impacto.data_referencia: data usada como semana de referência no cálculo
--    (PULA / DUPLICA / MUDA_DIA dependem do dia da semana em que a mudança passa a valer).
--    Ao trocar a vigência, a análise é recalculada com a nova data.

alter table public.publicacao add column if not exists aplicar_a_partir_de date;
comment on column public.publicacao.aplicar_a_partir_de is
  'Vigência escolhida na revisão (vai em vigencia.aplicar_a_partir_de). Nula = a partir de hoje.';

alter table public.analise_impacto add column if not exists data_referencia date;
comment on column public.analise_impacto.data_referencia is
  'Data (vigência) usada como semana de referência no cálculo do impacto.';
