import { diaIso, distancia, somarDias } from "../assinaturas/entregas.ts";
import type { PoliticaArea } from "../territorio/frete.ts";

/*
 * Agenda da home: entregas previstas dos próximos dias e o corte de cada uma
 * (fim da janela de envio da política). Puro, para `node --test`.
 */

/** Data e hora de São Paulo. */
export type Agora = { data: string; hora: string };

/** Entregas previstas numa data, por UF. */
export type EntregasDoDia = { data: string; total: number; porUf: Record<string, number> };

export type CorteDia = { ufs: string[]; data: string; hora: string; fechado: boolean };

export type AgendaDia = EntregasDoDia & {
  cortes: CorteDia[];
  /** UFs com entrega prevista, mas sem política de envio ativa nesse dia */
  semPolitica: string[];
};

const HORA_FIM = "23:59";
const hora = (h: string | null) => (h ? h.slice(0, 5) : HORA_FIM);

function juntar(cortes: { uf: string; data: string; hora: string }[], agora: Agora): CorteDia[] {
  const por = new Map<string, CorteDia>();
  for (const c of cortes) {
    const chave = `${c.data} ${c.hora}`;
    const atual = por.get(chave);
    if (atual) atual.ufs.push(c.uf);
    else por.set(chave, { ufs: [c.uf], data: c.data, hora: c.hora, fechado: chave < `${agora.data} ${agora.hora}` });
  }
  return [...por.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, c]) => c);
}

/** Um item por data com política ativa ou entrega prevista. */
export function montarAgenda(dias: EntregasDoDia[], politicas: PoliticaArea[], agora: Agora): AgendaDia[] {
  return dias
    .map((d) => {
      const dia = diaIso(d.data);
      const doDia = politicas.filter((p) => p.dia === dia);
      const cortes = doDia
        .filter((p) => p.janelaDia)
        .map((p) => ({ uf: p.uf, data: somarDias(d.data, -distancia(p.janelaDia!, dia)), hora: hora(p.janelaFim) }));
      const comPolitica = new Set(doDia.map((p) => p.uf));
      const semPolitica = Object.keys(d.porUf).filter((uf) => d.porUf[uf] > 0 && !comPolitica.has(uf));
      return { ...d, cortes: juntar(cortes, agora), semPolitica, atende: doDia.length > 0 };
    })
    .filter((d) => d.atende || d.total > 0)
    .map(({ data, total, porUf, cortes, semPolitica }) => ({ data, total, porUf, cortes, semPolitica }));
}

export type ProximoCorte = { data: string; hora: string; entregas: { data: string; ufs: string[] }[] };

/** O próximo fim de janela de envio e as entregas que ele fecha; null sem política com janela. */
export function proximoCorte(politicas: PoliticaArea[], agora: Agora): ProximoCorte | null {
  const hoje = diaIso(agora.data);
  let melhor: string | null = null;
  let entregas = new Map<string, string[]>();
  for (const p of politicas) {
    if (!p.janelaDia) continue;
    const h = hora(p.janelaFim);
    let data = somarDias(agora.data, distancia(hoje, p.janelaDia));
    if (data === agora.data && h < agora.hora) data = somarDias(data, 7);
    const chave = `${data} ${h}`;
    if (melhor && chave > melhor) continue;
    if (chave !== melhor) {
      melhor = chave;
      entregas = new Map();
    }
    const entrega = somarDias(data, distancia(p.janelaDia, p.dia));
    entregas.set(entrega, [...(entregas.get(entrega) ?? []), p.uf]);
  }
  if (!melhor) return null;
  const [data, h] = melhor.split(" ");
  return {
    data,
    hora: h,
    entregas: [...entregas.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([d, ufs]) => ({ data: d, ufs })),
  };
}
