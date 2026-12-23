import { z } from "zod";

/*
 * Resposta de GET /api/logistics/pvt/configuration/freights/{política}/{cep}/values
 * → o CEP está na tabela de frete da política? (sem I/O; testes em leitura-faixas.test.ts)
 *
 * A VTEX devolve as linhas da tabela que contêm o CEP; lista vazia = fora da
 * política. Tudo que não for claramente um dos dois casos lança: na dúvida, a
 * leitura falha e a cópia das faixas fica como está.
 */

const cep8 = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).replace(/\D/g, "").padStart(8, "0"))
  .pipe(z.string().regex(/^\d{8}$/));

const linhaSchema = z.object({
  zipCodeStart: cep8,
  zipCodeEnd: cep8,
  /** CEPs dentro da faixa em que a entrega está bloqueada */
  restrictedFreights: z.array(cep8).nullish(),
});

export type LinhaFrete = { inicio: string; fim: string; bloqueados: string[] };
export type RespostaCep = { tem: boolean; linhas: LinhaFrete[] };

const atende = (l: LinhaFrete, cep: string) => l.inicio <= cep && cep <= l.fim && !l.bloqueados.includes(cep);

export function interpretarResposta(cep: string, corpo: unknown): RespostaCep {
  const lidas = z.array(linhaSchema).safeParse(corpo);
  if (!lidas.success) throw new Error(`VTEX devolveu faixas fora do formato esperado para o CEP ${cep}.`);
  const linhas = lidas.data.map((l) => ({
    inicio: l.zipCodeStart <= l.zipCodeEnd ? l.zipCodeStart : l.zipCodeEnd,
    fim: l.zipCodeStart <= l.zipCodeEnd ? l.zipCodeEnd : l.zipCodeStart,
    bloqueados: l.restrictedFreights ?? [],
  }));
  if (linhas.length && !linhas.some((l) => l.inicio <= cep && cep <= l.fim)) {
    throw new Error(`VTEX devolveu faixas que não contêm o CEP ${cep}.`);
  }
  return { tem: linhas.some((l) => atende(l, cep)), linhas };
}

/**
 * Outros CEPs que a mesma resposta já resolve: os que estão numa das faixas
 * devolvidas têm entrega. Nada se conclui sobre os que ficaram de fora.
 */
export function cepsResolvidos(linhas: LinhaFrete[], ceps: Iterable<string>): string[] {
  return [...ceps].filter((c) => linhas.some((l) => atende(l, c)));
}
