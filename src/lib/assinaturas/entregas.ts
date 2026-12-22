import { ciclosNaSemana, type CicloBase } from "./ciclos.ts";

/*
 * Datas de ENTREGA previstas de uma assinatura. O ciclo da VTEX é o dia em que o
 * pedido é gerado; a entrega sai depois, pela janela da política de envio (mesma
 * regra de dia_entrega_da_compra() no banco): primeira janela a partir do pedido e,
 * dela, o dia de entrega. Não considera feriados. Puro, para `node --test`.
 */

export type EntregaBase = CicloBase & { dia_entrega?: number | null };

/** dia de entrega → dia da janela de envio (ISO, 1 = seg … 7 = dom), de uma UF */
export type Janelas = Map<number, number>;

/** Maior espera possível: até 6 dias pela janela e mais 6 pela entrega. */
const ESPERA_MAX = 12;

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

/** Data da entrega de um pedido gerado em `pedido`. Sem dia de entrega: a própria data. */
export function dataDaEntrega(pedido: string, diaEntrega: number | null | undefined, janelas?: Janelas): string {
  if (!diaEntrega) return pedido;
  const dia = diaIso(pedido);
  const janela = janelas?.get(diaEntrega);
  if (!janela) return somarDias(pedido, distancia(dia, diaEntrega));
  return somarDias(pedido, distancia(dia, janela) + distancia(janela, diaEntrega));
}

/** Entregas previstas entre `inicio` e `fim` (inclusive), YYYY-MM-DD. */
export function entregasNoPeriodo(a: EntregaBase, inicio: string, fim: string, janelas?: Janelas): string[] {
  return ciclosNaSemana(a, somarDias(inicio, -ESPERA_MAX), fim)
    .map((pedido) => dataDaEntrega(pedido, a.dia_entrega, janelas))
    .filter((d) => d >= inicio && d <= fim);
}
