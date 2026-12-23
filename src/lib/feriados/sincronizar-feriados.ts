import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getVtex, vtexConfig } from "@/lib/assinaturas/vtex";
import { lerFeriados } from "./feriados";

/*
 * Feriados da VTEX → public.feriado (só leitura na VTEX). Roda na rotina diária.
 *
 * Lê GET /api/logistics/pvt/configuration/holidays com a mesma permissão das
 * políticas de envio (Logistics viewer). A lista da VTEX substitui a do painel;
 * se a leitura falhar, a anterior fica e a falha aparece na home.
 */

const CAMINHO = "/api/logistics/pvt/configuration/holidays";

export type ResultadoFeriados = { lidos: number; invalidos: number };

export async function sincronizarFeriados(): Promise<ResultadoFeriados> {
  const admin = createAdminClient();
  const agora = new Date().toISOString();
  try {
    const { body } = await getVtex<unknown>(vtexConfig(), CAMINHO, {});
    if (!Array.isArray(body)) throw new Error("A VTEX não devolveu a lista de feriados. Nada foi alterado.");
    const { feriados, invalidos } = lerFeriados(body);
    if (body.length && !feriados.size) throw new Error("Nenhum feriado da VTEX veio no formato esperado. Nada foi alterado.");

    if (feriados.size) {
      const { error } = await admin.from("feriado").upsert(
        [...feriados].map(([data, nome]) => ({ data, nome, sincronizado_em: agora })),
        { onConflict: "data" },
      );
      if (error) throw new Error(`Falha ao gravar os feriados: ${error.message}`);
    }
    const { error: e2 } = await admin.from("feriado").delete().lt("sincronizado_em", agora);
    if (e2) throw new Error(`Falha ao tirar feriados que saíram da VTEX: ${e2.message}`);
    const { error: e3 } = await admin.from("feriado_leitura").update({ lido_em: agora, falha_em: null, erro: null }).eq("unica", true);
    if (e3) throw new Error(`Falha ao registrar a leitura dos feriados: ${e3.message}`);
    return { lidos: feriados.size, invalidos };
  } catch (err) {
    const erro = (err as Error).message.slice(0, 500);
    await admin.from("feriado_leitura").update({ falha_em: agora, erro }).eq("unica", true);
    throw err;
  }
}
