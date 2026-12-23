import "server-only";
import { chamarRotaCron } from "@/lib/cron/chamar-rota";
import { abrirLeitura, falharLeitura, type AberturaLeitura } from "./leitura-publicacao";

const ROTA = "/api/cron/conferir-publicacoes";

/**
 * Chama a rota que lê as versões `ids`, em ordem. `continuar`: a primeira já está
 * aberta. A rota responde na hora e trabalha em segundo plano.
 */
export async function chamarRotaDeLeitura(origem: string, ids: number[], continuar: boolean) {
  const params = new URLSearchParams({ ids: ids.join(",") });
  if (continuar) params.set("continuar", "1");
  try {
    await chamarRotaCron(origem, `${ROTA}?${params}`);
  } catch (err) {
    const erro = `A consulta à VTEX não começou: ${(err as Error).message}.`;
    if (continuar) await falharLeitura(ids[0], erro);
    else console.error("[leitura vtex]", erro);
    return { ok: false as const, motivo: erro };
  }
  return { ok: true as const };
}

/** Abre a leitura de uma versão e põe a rota para trabalhar nela. */
export async function dispararLeitura(publicacaoId: number, origem: string): Promise<AberturaLeitura> {
  const aberta = await abrirLeitura(publicacaoId, true);
  return aberta.ok ? chamarRotaDeLeitura(origem, [publicacaoId], true) : aberta;
}
