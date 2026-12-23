import { ciclosNaSemana, type CicloBase } from "./ciclos.ts";

/*
 * Datas de ENTREGA previstas de uma assinatura. O ciclo da VTEX é o dia em que o
 * pedido é gerado; a entrega sai depois, pela janela da política de envio (mesma
 * regra de dia_entrega_da_compra() no banco): primeira janela a partir do pedido e,
 * dela, o dia de entrega. Feriado cadastrado na VTEX não conta como dia útil e adia a
 * entrega, salvo na política que entrega em feriado. Puro, para `node --test`.
 */

export type EntregaBase = CicloBase & { dia_entrega?: number | null };

export type Janela = {
  /** dia da janela de envio (ISO, 1 = seg … 7 = dom) */
  dia: number;
  /** sábado conta como dia de entrega da política */
  sabado?: boolean;
  /** a política entrega em feriado */
  feriado?: boolean;
};

/** dia de entrega (ISO) → janela de envio, de uma UF */
export type Janelas = Map<number, Janela>;

/** Datas (YYYY-MM-DD) de feriado; serve um Set ou o Map de nomes. */
export type DatasFeriado = { has(data: string): boolean };

/** Maior espera: até 6 dias pela janela, 6 pela entrega e folga para feriados seguidos. */
export const ESPERA_MAX = 28;

export function somarDias(ymd: string, n: number) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 1 = segunda … 7 = domingo */
export function diaIso(ymd: string) {
  return new Date(`${ymd}T12:00:00Z`).getUTCDay() || 7;
}

/** Dias de `de` até o próximo `ate` (0 = mesmo dia). */
export const distancia = (de: number, ate: number) => (ate - de + 7) % 7;

/**
 * Entrega de `diaEntrega` adiada pelos feriados entre a janela (exclusive) e a entrega:
 * cada um que seria dia útil da política empurra a data um dia útil. O feriado no
 * próprio dia da janela não adia: na VTEX, com janela aberta, ele conta como dia útil.
 */
function adiar(janela: string, entrega: string, diaEntrega: number, regra: Omit<Janela, "dia">, feriados?: DatasFeriado): string {
  if (!feriados || regra.feriado) return entrega;
  const util = (d: string) => {
    const dia = diaIso(d);
    return dia < 6 || dia === diaEntrega || (dia === 6 && !!regra.sabado);
  };
  let faltam = 0;
  for (let d = somarDias(janela, 1); d <= entrega; d = somarDias(d, 1)) if (util(d) && feriados.has(d)) faltam += 1;
  let data = entrega;
  for (let i = 0; faltam > 0 && i < ESPERA_MAX; i++) {
    data = somarDias(data, 1);
    if (util(data) && !feriados.has(data)) faltam -= 1;
  }
  return data;
}

/** Data em que sai a entrega de uma janela de envio que fecha em `data`. */
export function entregaDaJanela(data: string, diaEntrega: number, janela: Janela, feriados?: DatasFeriado): string {
  return adiar(data, somarDias(data, distancia(janela.dia, diaEntrega)), diaEntrega, janela, feriados);
}

/** Data da entrega de um pedido gerado em `pedido`. Sem dia de entrega: a própria data. */
export function dataDaEntrega(pedido: string, diaEntrega: number | null | undefined, janelas?: Janelas, feriados?: DatasFeriado): string {
  if (!diaEntrega) return pedido;
  const dia = diaIso(pedido);
  const janela = janelas?.get(diaEntrega);
  if (janela) return entregaDaJanela(somarDias(pedido, distancia(dia, janela.dia)), diaEntrega, janela, feriados);
  // Sem janela conhecida, só o feriado no próprio dia da entrega adia.
  const entrega = somarDias(pedido, distancia(dia, diaEntrega));
  return adiar(somarDias(entrega, -1), entrega, diaEntrega, {}, feriados);
}

/** Entregas previstas entre `inicio` e `fim` (inclusive), YYYY-MM-DD. */
export function entregasNoPeriodo(a: EntregaBase, inicio: string, fim: string, janelas?: Janelas, feriados?: DatasFeriado): string[] {
  return ciclosNaSemana(a, somarDias(inicio, -ESPERA_MAX), fim)
    .map((pedido) => dataDaEntrega(pedido, a.dia_entrega, janelas, feriados))
    .filter((d) => d >= inicio && d <= fim);
}
