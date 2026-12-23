import { z } from "zod";

/*
 * Feriados da VTEX (sem I/O; testes em feriados.test.ts).
 *
 * O painel usa os feriados cadastrados na loja, e não um calendário próprio, para
 * prever o mesmo que a VTEX promete ao cliente. O calendário nacional abaixo serve
 * só para avisar quando falta um feriado no cadastro da loja.
 */

const dia = z.string().regex(/^\d{4}-\d{2}-\d{2}/).transform((s) => s.slice(0, 10));

/** Só os campos usados de GET /api/logistics/pvt/configuration/holidays. */
export const feriadoVtexSchema = z.object({
  name: z.string().nullish(),
  startDate: dia,
  endDate: dia.nullish(),
});

/** Data (YYYY-MM-DD) → nome do feriado. */
export type Feriados = ReadonlyMap<string, string>;

/** Proteção contra um período digitado errado (ex.: ano final trocado). */
const MAX_DIAS = 31;

function somar(ymd: string, n: number) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Itens da VTEX → uma data por dia de feriado, em ordem; conta os que não deu para ler. */
export function lerFeriados(itens: unknown[]): { feriados: Map<string, string>; invalidos: number } {
  const datas = new Map<string, string>();
  let invalidos = 0;
  for (const item of itens) {
    const p = feriadoVtexSchema.safeParse(item);
    if (!p.success || Number.isNaN(Date.parse(p.data.startDate))) {
      invalidos += 1;
      continue;
    }
    const { startDate } = p.data;
    const nome = p.data.name?.trim() || "Feriado";
    const fim = p.data.endDate && p.data.endDate > startDate ? p.data.endDate : startDate;
    let data = startDate;
    for (let n = 0; data <= fim && n < MAX_DIAS; n++, data = somar(data, 1)) {
      const outro = datas.get(data);
      datas.set(data, outro && outro !== nome ? `${outro} / ${nome}` : nome);
    }
  }
  return { feriados: new Map([...datas].sort(([a], [b]) => (a < b ? -1 : 1))), invalidos };
}

const NACIONAIS: [string, string][] = [
  ["01-01", "Confraternização Universal"],
  ["04-21", "Tiradentes"],
  ["05-01", "Dia do Trabalho"],
  ["09-07", "Independência"],
  ["10-12", "Nossa Senhora Aparecida"],
  ["11-02", "Finados"],
  ["11-15", "Proclamação da República"],
  ["11-20", "Consciência Negra"],
  ["12-25", "Natal"],
];

/** Domingo de Páscoa (algoritmo gregoriano anônimo). */
function pascoa(ano: number) {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return `${ano}-${String(Math.floor(n / 31)).padStart(2, "0")}-${String((n % 31) + 1).padStart(2, "0")}`;
}

/** Feriados nacionais entre `inicio` e `fim` (inclusive) que não estão no cadastro da VTEX. */
export function nacionaisForaDaVtex(feriados: Feriados, inicio: string, fim: string): { data: string; nome: string }[] {
  const out: { data: string; nome: string }[] = [];
  for (let ano = Number(inicio.slice(0, 4)); ano <= Number(fim.slice(0, 4)); ano++) {
    const doAno: [string, string][] = NACIONAIS.map(([md, nome]) => [`${ano}-${md}`, nome]);
    doAno.push([somar(pascoa(ano), -2), "Sexta-feira Santa"]);
    for (const [data, nome] of doAno) if (data >= inicio && data <= fim && !feriados.has(data)) out.push({ data, nome });
  }
  return out.sort((a, b) => (a.data < b.data ? -1 : 1));
}
