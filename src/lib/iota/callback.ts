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

/** Mensagens dos itens com erro, para o log da publicação. */
export function resumoErros(cb: CallbackIota): string | null {
  const erros = cb.itens.filter((i) => i.status === "ERRO");
  if (!erros.length) return null;
  return erros
    .map((i) => `item ${i.item_id}: ${i.mensagem ?? "erro sem mensagem"}`)
    .join("; ")
    .slice(0, 2000);
}
