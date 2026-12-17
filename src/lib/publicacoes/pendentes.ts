import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/dal";
import type { PendingChanges } from "@/components/painel/header";

/**
 * Rascunho em edição para o contador do header ("N alterações pendentes · X
 * assinantes impactados").
 *
 * - Se há uma publicação em REVISAO: N = itens dela; X = última análise de impacto.
 * - Senão: N = rascunhos soltos (rascunho_alteracao sem publicação); X = 0.
 */
export const getPendencias = cache(async (): Promise<PendingChanges | null> => {
  await requireUser();
  const supabase = await createClient();

  const { data: revisao, error } = await supabase
    .from("publicacao")
    .select("id")
    .eq("status", "REVISAO")
    .order("criado_em", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error("[pendencias] publicacao", error.message);
    return null;
  }

  if (revisao) {
    const [itens, analise] = await Promise.all([
      supabase.from("publicacao_item").select("id", { count: "exact", head: true }).eq("publicacao_id", revisao.id),
      supabase
        .from("analise_impacto")
        .select("qtd_assinaturas")
        .eq("publicacao_id", revisao.id)
        .order("gerada_em", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    return {
      changes: itens.count ?? 0,
      impactedSubscribers: analise.data?.qtd_assinaturas ?? 0,
      reviewHref: "/publicacoes/revisao",
    };
  }

  const { count } = await supabase
    .from("rascunho_alteracao")
    .select("id", { count: "exact", head: true })
    .is("publicacao_id", null);
  return count ? { changes: count, impactedSubscribers: 0, reviewHref: "/publicacoes/revisao" } : null;
});
