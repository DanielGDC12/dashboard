/*
 * Ciclos previstos de uma assinatura numa semana (sem pedidos: o painel não
 * lê pedidos da VTEX, que trazem dados pessoais). Puro, para `node --test`.
 *
 * Base: o próximo ciclo (nextPurchaseDate) e a frequência do plano; volta ou
 * avança de período em período até cair na semana. Mensal/anual: só o próximo
 * e o último ciclo contam. Ciclo pulado pelo cliente (isSkipped) não conta.
 */

export type CicloBase = {
  periodicidade: string | null;
  intervalo: number | null;
  proximo_ciclo: string | null;
  ultimo_ciclo?: string | null;
  pula_proximo?: boolean | null;
};

const DIA_MS = 86_400_000;
const t = (s: string) => Date.parse(`${s}T12:00:00Z`);
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Datas (YYYY-MM-DD) entre `inicio` e `fim` (inclusive) em que a assinatura tem ciclo. */
export function ciclosNaSemana(a: CicloBase, inicio: string, fim: string): string[] {
  if (!a.proximo_ciclo) return [];
  const ini = t(inicio);
  const end = t(fim);
  const prox = t(a.proximo_ciclo);
  const n = Math.max(1, a.intervalo ?? 1);
  const periodoDias = a.periodicidade === "WEEKLY" ? 7 * n : a.periodicidade === "DAILY" ? n : null;

  const datas: number[] = [];
  if (periodoDias) {
    const p = periodoDias * DIA_MS;
    // primeira ocorrência >= início, na mesma fase do próximo ciclo
    let d = prox - Math.floor((prox - ini) / p) * p;
    if (d < ini) d += p;
    for (; d <= end; d += p) datas.push(d);
  } else {
    for (const s of [a.proximo_ciclo, a.ultimo_ciclo]) if (s && t(s) >= ini && t(s) <= end) datas.push(t(s));
  }
  return [...new Set(datas)].filter((d) => !(a.pula_proximo && d === prox)).map(ymd);
}
