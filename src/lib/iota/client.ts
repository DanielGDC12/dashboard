import "server-only";
import { respostaIotaSchema, type RespostaIota } from "./contrato";

/*
 * Cliente do Iota.Hub. Credenciais SÓ no servidor (X-API-Key / X-API-Token).
 * Nunca importe este módulo de um Client Component.
 */

/** O painel só publica regras de frete; assinaturas não são atualizadas por aqui (08/12/2026). */
export type EndpointIota = "freight";

export type ResultadoIota = {
  ok: boolean;
  httpStatus: number | null;
  body: RespostaIota | { raw: string } | null;
  erro: string | null;
  duracaoMs: number;
};

export function iotaConfig() {
  const baseUrl = process.env.IOTA_API_BASE_URL ?? "https://api.hub.iotaapp.com.br/provider/mantiqueira/";
  const apiKey = process.env.IOTA_API_KEY;
  const apiToken = process.env.IOTA_API_TOKEN;
  if (!apiKey || !apiToken) {
    throw new Error("Iota.Hub não configurado: defina IOTA_API_KEY e IOTA_API_TOKEN (.env.local).");
  }
  return {
    baseUrl: baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`,
    apiKey,
    apiToken,
    /** Opcional: para onde o Iota.Hub devolve o resultado assíncrono. */
    callbackUrl: process.env.IOTA_CALLBACK_URL || null,
    timeoutMs: Number(process.env.IOTA_TIMEOUT_MS ?? 30_000),
  };
}

/** POST no endpoint do API Provider. Nunca lança: erros voltam em `erro`. */
export async function postIota(endpoint: EndpointIota, payload: unknown): Promise<ResultadoIota> {
  const inicio = Date.now();
  let cfg: ReturnType<typeof iotaConfig>;
  try {
    cfg = iotaConfig();
  } catch (err) {
    return { ok: false, httpStatus: null, body: null, erro: (err as Error).message, duracaoMs: 0 };
  }

  try {
    const res = await fetch(new URL(endpoint, cfg.baseUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-API-Key": cfg.apiKey,
        "X-API-Token": cfg.apiToken,
      },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: AbortSignal.timeout(cfg.timeoutMs),
    });

    const texto = await res.text();
    let body: ResultadoIota["body"] = null;
    if (texto) {
      try {
        const parsed = respostaIotaSchema.safeParse(JSON.parse(texto));
        body = parsed.success ? parsed.data : { raw: texto.slice(0, 4000) };
      } catch {
        body = { raw: texto.slice(0, 4000) };
      }
    }

    const msg = body && "message" in body ? body.message : undefined;
    const erro = res.ok
      ? null
      : res.status === 401
        ? `Credenciais do Iota.Hub recusadas (401)${msg ? `: ${msg}` : ""}`
        : `Iota.Hub respondeu ${res.status}${msg ? `: ${msg}` : ""}`;

    return { ok: res.ok, httpStatus: res.status, body, erro, duracaoMs: Date.now() - inicio };
  } catch (err) {
    const e = err as Error;
    const erro =
      e.name === "TimeoutError"
        ? `Iota.Hub não respondeu em ${cfg.timeoutMs / 1000}s`
        : `Falha de rede ao chamar o Iota.Hub: ${e.message}`;
    return { ok: false, httpStatus: null, body: null, erro, duracaoMs: Date.now() - inicio };
  }
}
