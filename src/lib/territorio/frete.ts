/*
 * Frete, prazo e corte de uma área a partir das políticas de envio da VTEX
 * (tabela_frete). Puro, para `node --test src/lib/territorio/frete.test.ts`.
 *
 * Não existe cut-off explícito na VTEX: o corte é o fim da janela de envio
 * (janela_fim do janela_dia). Ex.: Quarta SP = pedido até seg 23:59 → entrega qua.
 */

export type PoliticaArea = {
  uf: string;
  dia: number;
  valor: number | null;
  prazo: number | null;
  janelaDia: number | null;
  janelaFim: string | null;
  /** sábado conta como dia de entrega da política */
  sabado?: boolean;
  /** a política entrega em feriado (falso: o feriado adia a entrega) */
  entregaFeriado?: boolean;
};

const CURTO = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];
const curto = (d: number) => CURTO[d - 1] ?? "?";

export type Corte = { dia: number; janelaDia: number | null; janelaFim: string | null; texto: string };

/** "23:59:00" → "23:59" */
function hora(h: string | null) {
  return h ? h.slice(0, 5) : null;
}

/** Corte de cada dia da área (na ordem dos dias). Dia sem política ativa na UF: "sem política". */
export function cortesDaArea(politicas: PoliticaArea[], uf: string, dias: number[]): Corte[] {
  return [...new Set(dias)]
    .sort((a, b) => a - b)
    .map((dia) => {
      const p = politicas.find((x) => x.uf === uf && x.dia === dia);
      if (!p || !p.janelaDia) return { dia, janelaDia: null, janelaFim: null, texto: `${curto(dia)}: sem política de envio ativa` };
      const h = hora(p.janelaFim);
      return { dia, janelaDia: p.janelaDia, janelaFim: h, texto: `pedido até ${curto(p.janelaDia)}${h ? ` ${h}` : ""} → entrega ${curto(dia)}` };
    });
}

/** Frete e prazo da UF: valores distintos das políticas ativas (normalmente um só). */
export function freteDaUf(politicas: PoliticaArea[], uf: string) {
  const daUf = politicas.filter((p) => p.uf === uf);
  const valores = [...new Set(daUf.map((p) => p.valor).filter((v): v is number => v != null))].sort((a, b) => a - b);
  const prazos = [...new Set(daUf.map((p) => p.prazo).filter((v): v is number => v != null))].sort((a, b) => a - b);
  return { politicas: daUf.length, valores, prazos, dias: [...new Set(daUf.map((p) => p.dia))].sort((a, b) => a - b) };
}

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** "R$ 7,90" ou "R$ 6,50 a R$ 7,90"; null sem política. */
export function textoValor(valores: number[]) {
  if (!valores.length) return null;
  const a = brl.format(valores[0]);
  return valores.length === 1 ? a : `${a} a ${brl.format(valores[valores.length - 1])}`;
}

/** "2 dias úteis" ou "1 a 2 dias úteis"; null sem política. */
export function textoPrazo(prazos: number[]) {
  if (!prazos.length) return null;
  const f = (n: number) => String(n).replace(".", ",");
  const um = prazos.length === 1 && prazos[0] === 1;
  return prazos.length === 1 ? `${f(prazos[0])} ${um ? "dia útil" : "dias úteis"}` : `${f(prazos[0])} a ${f(prazos[prazos.length - 1])} dias úteis`;
}
