-- =============================================================================
-- Remove as assinaturas FICTÍCIAS do seed antigo (decisão de 08/12/2026: só dados reais).
--
-- Rodar UMA vez no banco que recebeu o seed antigo, DEPOIS da migration
-- 20261208120000_assinaturas_sem_dados_pessoais.sql.
-- Fictícias = nunca sincronizadas (sincronizado_em nulo); as que vieram da VTEX ficam.
-- Território, regras, publicações e rascunhos não são tocados.
-- =============================================================================
begin;

-- As análises de impacto foram calculadas com as assinaturas fictícias.
-- O rascunho em revisão recalcula a análise na próxima edição.
delete from public.impacto_assinatura;
delete from public.analise_impacto;

delete from public.assinatura where sincronizado_em is null;

select count(*) as assinaturas_restantes from public.assinatura;

commit;
