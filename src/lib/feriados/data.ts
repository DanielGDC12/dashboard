import "server-only";
import { cache } from "react";
import { requireUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import type { Feriados } from "./feriados";

export type CadastroFeriados = {
  feriados: Feriados;
  /** última leitura boa da VTEX (null = nunca lida) */
  lidoEm: string | null;
  /** a leitura mais recente falhou */
  erro: string | null;
};

/** Feriados copiados da VTEX, com a situação da cópia (uma leitura por requisição). */
export const getFeriados = cache(async (): Promise<CadastroFeriados> => {
  await requireUser();
  const supabase = await createClient();
  const [lista, leitura] = await Promise.all([
    // A VTEX aceita até 250 feriados; os mais recentes primeiro, por garantia.
    supabase.from("feriado").select("data, nome").order("data", { ascending: false }).limit(1000),
    supabase.from("feriado_leitura").select("lido_em, erro").maybeSingle(),
  ]);
  for (const r of [lista, leitura]) if (r.error) throw new Error(`[feriados] ${r.error.message}`);
  return {
    feriados: new Map((lista.data ?? []).map((f) => [f.data as string, f.nome as string])),
    lidoEm: (leitura.data?.lido_em as string | null) ?? null,
    erro: (leitura.data?.erro as string | null) ?? null,
  };
});
