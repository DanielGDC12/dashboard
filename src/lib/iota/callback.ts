import { z } from "zod";

/*
 * Callback da IOTA (contrato v2, 21/12/2026). Depois de aplicar o POST /freight
 * na VTEX, a IOTA faz POST em IOTA_CALLBACK_URL com o header X-Callback-Token e
 * o resultado de cada item. Puro (sem I/O), para teste com `node --test`.
 */

export const STATUS_CALLBACK = ["SUCESSO", "PARCIAL", "ERRO"] as const;

export const callbackSchema = z.object({
  schema_version: z.string(),
  publicacao_id: z.string().regex(/^\d+$/),
  chave_idempotencia: z.string().min(1),
  /** Hash único da publicação, o mesmo enviado em publicacao.hash. */
  hash: z.string().regex(/^[0-9a-f]{64}$/).nullish(),
  protocolo: z.string().nullish(),
  modo: z.enum(["REAL", "SIMULACAO"]),
  status: z.enum(STATUS_CALLBACK),
  concluido_em: z.string().nullish(),
  itens: z.array(
    z
      .object({
        seq: z.number().int().nullish(),
        item_id: z.string().regex(/^\d+$/),
        status: z.enum(["SUCESSO", "ERRO"]),
        mensagem: z.string().nullish(),
      })
      .loose(),
  ),
});
export type CallbackIota = z.infer<typeof callbackSchema>;

/** Compara o token sem vazar o tamanho do acerto pelo tempo. */
export function tokenConfere(recebido: string | null, esperado: string | undefined): boolean {
  if (!recebido || !esperado) return false;
  const a = new TextEncoder().encode(recebido);
  const b = new TextEncoder().encode(esperado);
  let dif = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) dif |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return dif === 0;
}

/** "mtq-frete-45-t2" → 2. */
export function tentativaDaChave(chave: string): number | null {
  const m = /^mtq-frete-(\d+)-t(\d+)$/.exec(chave);
  return m ? Number(m[2]) : null;
}

/**
 * Um resultado por item. Um item pode ir em mais de uma linha do POST /freight (uma por
 * combinação de dias): só vale SUCESSO se todas as linhas dele deram certo.
 */
export function resultadoPorItem(cb: CallbackIota) {
  const out = new Map<string, { item_id: string; status: "SUCESSO" | "ERRO"; seq: number | null }>();
  for (const i of cb.itens) {
    const antes = out.get(i.item_id);
    if (!antes) out.set(i.item_id, { item_id: i.item_id, status: i.status, seq: i.seq ?? null });
    else if (i.status === "ERRO") antes.status = "ERRO";
  }
  return [...out.values()];
}

/** Mensagens dos itens com erro, para o log da publicação. */
export function resumoErros(cb: CallbackIota): string | null {
  const erros = cb.itens.filter((i) => i.status === "ERRO");
  if (!erros.length) return null;
  return erros
    .map((i) => `item ${i.item_id}: ${i.mensagem ?? "erro sem mensagem"}`)
    .join("; ")
    .slice(0, 2000);
}
