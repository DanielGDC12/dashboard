import { FREQUENCIAS_DIAS, type Frequencia } from "./projecao.ts";
import { SITUACOES, type Situacao } from "./area.ts";

/*
 * Filtros da aba Assinaturas (URL ↔ objeto). Puro, para `node --test`.
 * Todos se somam (E): status E plano E faixa de CEP E situação.
 *
 * URL: /assinaturas?status=pausadas&plano=21&cep_de=05400-000&cep_ate=05499-999&situacao=dia_fora&pagina=2
 */

export type FiltroStatus = "ATIVA" | "PAUSADA";

export type Filtros = {
  status: FiltroStatus;
  plano: Frequencia | null;
  /** CEP-8 inicial da faixa (inclusive) */
  cepDe: string | null;
  /** CEP-8 final da faixa (inclusive) */
  cepAte: string | null;
  situacao: Situacao | null;
  pagina: number;
};

export const PLANOS: Frequencia[] = [...FREQUENCIAS_DIAS.map((d) => `${d}_DIAS` as const), "OUTRA"];

type Params = Record<string, string | string[] | undefined>;
const um = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";

/** Valor do plano na URL: "21" para 21_DIAS, "outra" para OUTRA. */
export const planoParam = (p: Frequencia) => (p === "OUTRA" ? "outra" : p.replace("_DIAS", ""));

/**
 * Limite da faixa de CEP. Só dígitos; CEP incompleto vale como começo:
 * "054" → de 05400-000 até 05499-999. Mais de 8 dígitos = inválido (null).
 */
export function limiteCep(valor: string | undefined, lado: "de" | "ate"): string | null {
  const d = (valor ?? "").replace(/\D/g, "");
  if (!d || d.length > 8) return null;
  return d.padEnd(8, lado === "de" ? "0" : "9");
}

export function lerFiltros(sp: Params): Filtros {
  const plano = PLANOS.find((p) => planoParam(p) === um(sp.plano).toLowerCase()) ?? null;
  const sit = um(sp.situacao).toUpperCase();
  let cepDe = limiteCep(um(sp.cep_de), "de");
  let cepAte = limiteCep(um(sp.cep_ate), "ate");
  if (cepDe && cepAte && cepDe > cepAte) [cepDe, cepAte] = [limiteCep(um(sp.cep_ate), "de"), limiteCep(um(sp.cep_de), "ate")];
  const n = Number.parseInt(um(sp.pagina), 10);
  return {
    status: um(sp.status) === "pausadas" ? "PAUSADA" : "ATIVA",
    plano,
    cepDe,
    cepAte,
    situacao: SITUACOES.find((s) => s === sit) ?? null,
    pagina: Number.isFinite(n) ? Math.min(Math.max(n, 1), 5000) : 1,
  };
}

export const temFiltro = (f: Filtros) => !!(f.plano || f.cepDe || f.cepAte || f.situacao);

export const cepComHifen = (cep: string) => `${cep.slice(0, 5)}-${cep.slice(5)}`;

/** Link da aba com os filtros de `f` trocados por `mudar` (troca de filtro volta à página 1). */
export function hrefAssinaturas(f: Filtros, mudar: Partial<Filtros> = {}): string {
  const g = { ...f, ...mudar };
  if (!("pagina" in mudar)) g.pagina = 1;
  const p = new URLSearchParams();
  if (g.status === "PAUSADA") p.set("status", "pausadas");
  if (g.plano) p.set("plano", planoParam(g.plano));
  if (g.cepDe) p.set("cep_de", cepComHifen(g.cepDe));
  if (g.cepAte) p.set("cep_ate", cepComHifen(g.cepAte));
  if (g.situacao) p.set("situacao", g.situacao.toLowerCase());
  if (g.pagina > 1) p.set("pagina", String(g.pagina));
  const s = p.toString();
  return `/assinaturas${s ? `?${s}` : ""}`;
}
