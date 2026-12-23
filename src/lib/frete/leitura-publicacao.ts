import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getVtex, vtexConfig, type Config } from "@/lib/assinaturas/vtex";
import { cepsResolvidos, interpretarResposta } from "./leitura-faixas";

/*
 * Faixas da VTEX nas áreas de uma publicação (Fase 4.3; só leitura na VTEX).
 *
 * A API não lista a tabela de frete inteira, então o painel consulta CEP por CEP,
 * só nos CEPs da versão e nas políticas ativas da UF, com
 * GET /api/logistics/pvt/configuration/freights/{política}/{cep}/values
 * (mesma permissão das políticas: Logistics viewer).
 *
 * As respostas ficam em leitura_vtex_cep. Só com todas elas a cópia das faixas
 * muda, numa transação (leitura_vtex_aplicar). Qualquer erro encerra a leitura
 * como FALHA sem tocar na cópia. Roda em etapas (300 s por função na Vercel):
 * api/cron/conferir-publicacoes chama a próxima.
 */

/** Acima disto (CEP × política), a leitura CEP a CEP não compensa: usar as planilhas. */
const MAX_PARES = Number(process.env.VTEX_FRETE_MAX_CONSULTAS ?? 30_000);
const CONCORRENCIA = Math.max(1, Number(process.env.VTEX_FRETE_CONCORRENCIA ?? 5));
const MAX_ETAPAS = 15;
/** CEPs lidos do banco por vez, de uma política. */
const LOTE = 500;
/** Consultas entre uma gravação e outra. */
const GRAVAR_A_CADA = 50;

type Admin = ReturnType<typeof createAdminClient>;
export type AberturaLeitura = { ok: true } | { ok: false; motivo: string };

/** Abre a leitura. `reiniciar`: pedido de uma pessoa ou callback (zera as tentativas). */
export async function abrirLeitura(publicacaoId: number, reiniciar: boolean): Promise<AberturaLeitura> {
  const { data, error } = await createAdminClient().rpc("leitura_vtex_abrir", {
    p_publicacao_id: publicacaoId,
    p_max_pares: MAX_PARES,
    p_reiniciar: reiniciar,
  });
  if (error) return { ok: false, motivo: `Não foi possível começar a consulta: ${error.message}` };
  const r = data as { ok: boolean; motivo?: string };
  return r.ok ? { ok: true } : { ok: false, motivo: r.motivo ?? "Não foi possível começar a consulta." };
}

export async function publicacoesPendentes(): Promise<number[]> {
  const { data, error } = await createAdminClient().rpc("leitura_vtex_pendentes");
  if (error) throw new Error(`leitura_vtex_pendentes: ${error.message}`);
  return ((data ?? []) as (number | string)[]).map(Number);
}

/** Encerra como FALHA. A cópia das faixas não muda. */
export async function falharLeitura(publicacaoId: number, erro: string) {
  console.error("[leitura vtex]", publicacaoId, erro.slice(0, 500));
  const { error } = await createAdminClient()
    .from("leitura_vtex")
    .update({ status: "FALHA", erro: erro.slice(0, 500), atualizada_em: new Date().toISOString() })
    .eq("publicacao_id", publicacaoId)
    .eq("status", "EM_ANDAMENTO");
  if (error) console.error("[leitura vtex] falha não registrada", publicacaoId, error.message);
}

/** Roda até `prazo` (epoch ms). true = falta etapa. Erros encerram a leitura. */
export async function executarLeitura(publicacaoId: number, prazo: number): Promise<boolean> {
  try {
    const admin = createAdminClient();
    const { data: l, error } = await admin.from("leitura_vtex").select("status, etapas").eq("publicacao_id", publicacaoId).maybeSingle();
    if (error) throw new Error(`leitura_vtex: ${error.message}`);
    if (l?.status !== "EM_ANDAMENTO") return false;
    if (l.etapas >= MAX_ETAPAS) throw new Error(`A consulta passou de ${MAX_ETAPAS} etapas.`);
    const { error: e2 } = await admin
      .from("leitura_vtex")
      .update({ etapas: l.etapas + 1, atualizada_em: new Date().toISOString() })
      .eq("publicacao_id", publicacaoId);
    if (e2) throw new Error(`leitura_vtex: ${e2.message}`);

    const cfg = vtexConfig();
    await conferirControles(admin, cfg, publicacaoId);
    for (;;) {
      const lote = await proximoLote(admin, publicacaoId);
      if (!lote) break;
      if (!(await lerLote(admin, cfg, publicacaoId, lote, prazo))) return true;
    }
    if (Date.now() >= prazo) return true;

    const { data, error: e3 } = await admin.rpc("leitura_vtex_aplicar", { p_publicacao_id: publicacaoId });
    if (e3) throw new Error(`As respostas da VTEX não foram aplicadas: ${e3.message}`);
    console.info("[leitura vtex]", publicacaoId, JSON.stringify(data));
    return false;
  } catch (err) {
    await falharLeitura(publicacaoId, (err as Error).message);
    return false;
  }
}

async function consultar(cfg: Config, politica: string, cep: string) {
  const { status, body } = await getVtex<unknown>(
    cfg,
    `/api/logistics/pvt/configuration/freights/${encodeURIComponent(politica)}/${cep}/values`,
    {},
  );
  // 404 não está documentado aqui: pode ser política ou rota errada, não "sem entrega".
  if (status === 404) throw new Error(`VTEX respondeu 404 para a política ${politica} no CEP ${cep}.`);
  return interpretarResposta(cep, body);
}

/** "Sem entrega" só é confiável se a VTEX confirmar um CEP que sabemos ter entrega. */
async function conferirControles(admin: Admin, cfg: Config, publicacaoId: number) {
  const { data, error } = await admin.rpc("leitura_vtex_controles", { p_publicacao_id: publicacaoId });
  if (error) throw new Error(`leitura_vtex_controles: ${error.message}`);
  for (const { vtex_id, ceps } of data as { vtex_id: string; ceps: string[] }[]) {
    let confirmou = ceps.length === 0;
    for (const cep of ceps) {
      if ((await consultar(cfg, vtex_id, cep)).tem) {
        confirmou = true;
        break;
      }
    }
    if (!confirmou) throw new Error(`A VTEX não confirmou nenhum CEP conhecido da política ${vtex_id}. Nada foi alterado.`);
  }
}

type Lote = { tabelaId: number; politica: string; ceps: string[] };

async function proximoLote(admin: Admin, publicacaoId: number): Promise<Lote | null> {
  const { data, error } = await admin
    .from("leitura_vtex_cep")
    .select("tabela_frete_id, cep, tabela_frete(vtex_id)")
    .eq("publicacao_id", publicacaoId)
    .is("tem", null)
    .order("tabela_frete_id")
    .order("cep")
    .limit(LOTE);
  if (error) throw new Error(`leitura_vtex_cep: ${error.message}`);
  const linhas = (data ?? []) as unknown as { tabela_frete_id: number; cep: string; tabela_frete: { vtex_id: string } }[];
  if (!linhas.length) return null;
  const { tabela_frete_id: tabelaId, tabela_frete } = linhas[0];
  return { tabelaId, politica: tabela_frete.vtex_id, ceps: linhas.filter((l) => l.tabela_frete_id === tabelaId).map((l) => l.cep) };
}

/** Consulta os CEPs do lote. false = o prazo acabou antes (o que foi lido está gravado). */
async function lerLote(admin: Admin, cfg: Config, publicacaoId: number, lote: Lote, prazo: number): Promise<boolean> {
  const faltam = new Set(lote.ceps);
  let lidos: { cep: string; tem: boolean }[] = [];

  const gravar = async () => {
    if (!lidos.length) return;
    const itens = lidos;
    lidos = [];
    const { error } = await admin.rpc("leitura_vtex_gravar", { p_publicacao_id: publicacaoId, p_tabela_frete_id: lote.tabelaId, p_itens: itens });
    if (error) throw new Error(`leitura_vtex_gravar: ${error.message}`);
  };

  while (faltam.size && Date.now() < prazo) {
    const grupo = [...faltam].slice(0, GRAVAR_A_CADA);
    for (let i = 0; i < grupo.length && Date.now() < prazo; i += CONCORRENCIA) {
      // Um vizinho pode ter resolvido o CEP nesta mesma volta.
      const agora = grupo.slice(i, i + CONCORRENCIA).filter((c) => faltam.has(c));
      const respostas = await Promise.all(agora.map(async (cep) => ({ cep, ...(await consultar(cfg, lote.politica, cep)) })));
      for (const r of respostas) {
        if (faltam.delete(r.cep)) lidos.push({ cep: r.cep, tem: r.tem });
      }
      for (const r of respostas) {
        for (const cep of cepsResolvidos(r.linhas, faltam)) {
          faltam.delete(cep);
          lidos.push({ cep, tem: true });
        }
      }
    }
    await gravar();
  }
  return faltam.size === 0;
}
