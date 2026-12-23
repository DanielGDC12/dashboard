/*
 * Painel × VTEX por dia (Fase 4): a rua tem os MESMOS dias de entrega nos dois
 * lados? Mesma regra da view vw_rua_painel_vtex. Puro (sem I/O), para teste com
 * `node --test`.
 */

/**
 * SEM_VTEX: liberada no painel, CEP em nenhuma política ativa da VTEX.
 * COM_VTEX: fechada no painel, CEP com entrega na VTEX.
 * DIAS: entrega nos dois lados, em dias diferentes.
 */
export type Divergencia = "SEM_VTEX" | "COM_VTEX" | "DIAS";

export type TotaisDivergencia = { semVtex: number; comVtex: number; dias: number };

export function divergenciaVtex(rua: { liberada: boolean; dias: number[]; vtexDias: number[] }): Divergencia | null {
  const { liberada, vtexDias } = rua;
  if (!liberada) return vtexDias.length ? "COM_VTEX" : null;
  if (!vtexDias.length) return "SEM_VTEX";
  const painel = new Set(rua.dias);
  const vtex = new Set(vtexDias);
  return painel.size === vtex.size && [...painel].every((d) => vtex.has(d)) ? null : "DIAS";
}

export const DIVERGENCIA_TEXTO: Record<Divergencia, string> = {
  SEM_VTEX: "Liberada no painel, sem entrega na VTEX",
  COM_VTEX: "Fechada no painel, com entrega na VTEX",
  DIAS: "Dias diferentes no painel e na VTEX",
};

export const totalDivergencias = (t: TotaisDivergencia) => t.semVtex + t.comVtex + t.dias;

/**
 * A cópia das tabelas de frete já reflete a versão?
 *  - SEM_RESULTADO: a IOTA ainda não devolveu o resultado (nada mudou no cadastro);
 *  - VIGENCIA_FUTURA: os dias novos ainda não valem;
 *  - TABELAS_ANTIGAS: a última leitura na VTEX (ou planilha) é de antes de a versão valer;
 *  - CONFERIDA: dá para confiar na comparação.
 */
export type SituacaoConferencia = "SEM_RESULTADO" | "VIGENCIA_FUTURA" | "TABELAS_ANTIGAS" | "CONFERIDA";

export function situacaoConferencia(o: {
  /** quando o resultado da IOTA foi aplicado (ISO) */
  aplicadaEm: string | null;
  /** YYYY-MM-DD */
  vigencia: string | null;
  /** YYYY-MM-DD em São Paulo */
  hoje: string;
  /** leitura da versão na VTEX ou importação das planilhas, o que for mais novo (ISO) */
  tabelasEm: string | null;
}): SituacaoConferencia {
  if (!o.aplicadaEm) return "SEM_RESULTADO";
  if (o.vigencia && o.vigencia > o.hoje) return "VIGENCIA_FUTURA";
  const inicioVigencia = o.vigencia ? new Date(`${o.vigencia}T00:00:00-03:00`).getTime() : 0;
  const valeDesde = Math.max(new Date(o.aplicadaEm).getTime(), inicioVigencia);
  return o.tabelasEm && new Date(o.tabelasEm).getTime() >= valeDesde ? "CONFERIDA" : "TABELAS_ANTIGAS";
}
