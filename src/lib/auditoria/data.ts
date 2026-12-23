import "server-only";
import { requireUser } from "@/lib/auth/dal";
import { pode } from "@/lib/auth/permissoes";
import { createAdminClient } from "@/lib/supabase/admin";
import { descreverEvento, eventosDoGrupo, limparBusca, type GrupoAuditoria, type LinhaDescrita } from "./eventos";

/*
 * Leitura de auth_audit_log para a aba Auditoria. A tabela não tem política de
 * RLS: só o servidor lê (service role), depois de checar a permissão aqui.
 */

export const POR_PAGINA = 50;

export type LinhaAuditoria = LinhaDescrita & { id: number; em: string; ip: string | null };

export type Auditoria = { linhas: LinhaAuditoria[]; total: number; pagina: number; totalPaginas: number };

/** null = sem permissão. */
export async function getAuditoria(f: { grupo: GrupoAuditoria | null; busca: string; pagina: number }): Promise<Auditoria | null> {
  if (!pode(await requireUser(), "ver_auditoria")) return null;

  const consulta = () => {
    let q = createAdminClient().from("auth_audit_log").select("id, event, email, ip, metadata, created_at", { count: "exact" });
    if (f.grupo) q = q.in("event", eventosDoGrupo(f.grupo));
    const b = limparBusca(f.busca);
    if (b) q = q.or(`email.ilike."%${b}%",metadata->>by.ilike."%${b}%"`);
    return q.order("id", { ascending: false });
  };

  const inicio = (f.pagina - 1) * POR_PAGINA;
  const { data, count, error } = await consulta().range(inicio, inicio + POR_PAGINA - 1);
  // Página além do fim (link antigo): o PostgREST devolve PGRST103.
  if (error && error.code !== "PGRST103") throw new Error(`auditoria: ${error.message}`);

  const total = count ?? 0;
  return {
    linhas: (data ?? []).map((r) => ({
      id: r.id as number,
      em: r.created_at as string,
      ip: r.ip as string | null,
      ...descreverEvento(r.event as string, r.email as string | null, r.metadata as Record<string, unknown> | null),
    })),
    total,
    pagina: f.pagina,
    totalPaginas: Math.max(1, Math.ceil(total / POR_PAGINA)),
  };
}
