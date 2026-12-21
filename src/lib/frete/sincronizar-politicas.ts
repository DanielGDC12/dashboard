import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getVtex, vtexConfig } from "@/lib/assinaturas/vtex";
import { aplicarPolitica, politicaVtexSchema, type LinhaPolitica, type PoliticaVtex } from "./politicas";

/*
 * Políticas de envio VTEX → public.tabela_frete (só leitura na VTEX).
 * Roda na rotina diária, junto das assinaturas (api/cron/sincronizar-assinaturas).
 *
 * Lê GET /api/logistics/pvt/shipping-policies (app key com Logistics › Logistics
 * access › Logistics viewer) e, para cada tabela_frete casada pelo vtex_id EXATO,
 * grava nome, ativa, janela de envio, sábado e o dia de entrega calculado
 * (politicas.ts). Faixas de CEP, valor, prazo e peso vêm da carga das planilhas
 * (tabelas_frete.py) e não mudam aqui. Políticas ativas na VTEX que o painel não
 * conhece só aparecem no resultado: sem planilha não há faixas para carregar.
 */

type Paginada = { items?: unknown[]; paging?: { page?: number; pages?: number } };

const POR_PAGINA = 50;
const MAX_PAGINAS = 20;

export type ResultadoPoliticas = {
  lidas: number;
  invalidas: number;
  atualizadas: number;
  comAviso: { vtex_id: string; aviso: string }[];
  naoCadastradas: { id: string; nome: string | null }[];
};

async function listarPoliticas(): Promise<{ politicas: PoliticaVtex[]; invalidas: number }> {
  const cfg = vtexConfig();
  const politicas: PoliticaVtex[] = [];
  let invalidas = 0;
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const { body } = await getVtex<Paginada>(cfg, "/api/logistics/pvt/shipping-policies", {
      page: String(pagina),
      perPage: String(POR_PAGINA),
    });
    const itens = body?.items ?? [];
    for (const item of itens) {
      const p = politicaVtexSchema.safeParse(item);
      if (p.success) politicas.push(p.data);
      else invalidas += 1;
    }
    const paginas = body?.paging?.pages;
    if (paginas != null ? pagina >= paginas : itens.length < POR_PAGINA) break;
  }
  return { politicas, invalidas };
}

export async function sincronizarPoliticas(): Promise<ResultadoPoliticas> {
  const admin = createAdminClient();
  const { politicas, invalidas } = await listarPoliticas();
  if (!politicas.length) throw new Error("A VTEX não devolveu nenhuma política de envio. Nada foi alterado; confira a conta e a app key.");

  const { data, error } = await admin.from("tabela_frete").select("id, vtex_id, dia_semana, prazo_dias").order("id");
  if (error) throw new Error(`Falha ao ler tabela_frete: ${error.message}`);
  const linhas = (data ?? []) as (LinhaPolitica & { id: number })[];

  // Casamento exato: os IDs do RJ são quase iguais aos de SP.
  const porId = new Map(politicas.map((p) => [p.id, p]));
  if (linhas.length && !linhas.some((l) => porId.has(l.vtex_id))) {
    throw new Error("Nenhuma política da VTEX casa com tabela_frete. Nada foi alterado; confira a conta (VTEX_ACCOUNT).");
  }

  const agora = new Date().toISOString();
  const resultado: ResultadoPoliticas = { lidas: politicas.length, invalidas, atualizadas: 0, comAviso: [], naoCadastradas: [] };
  for (const linha of linhas) {
    const mudanca = aplicarPolitica(linha, porId.get(linha.vtex_id));
    let { error: e2 } = await admin.from("tabela_frete").update({ ...mudanca, sincronizado_em: agora }).eq("id", linha.id);
    if (e2) {
      // Ex.: duas políticas ativas no mesmo UF + dia. Guarda só o aviso.
      mudanca.aviso = `Leitura não aplicada: ${e2.message}`.slice(0, 500);
      ({ error: e2 } = await admin.from("tabela_frete").update({ aviso: mudanca.aviso }).eq("id", linha.id));
      if (e2) throw new Error(`Falha ao gravar a política ${linha.vtex_id}: ${e2.message}`);
    } else {
      resultado.atualizadas += 1;
    }
    if (mudanca.aviso) resultado.comAviso.push({ vtex_id: linha.vtex_id, aviso: mudanca.aviso });
  }

  const conhecidas = new Set(linhas.map((l) => l.vtex_id));
  resultado.naoCadastradas = politicas.filter((p) => p.isActive && !conhecidas.has(p.id)).map((p) => ({ id: p.id, nome: p.name ?? null }));
  return resultado;
}
