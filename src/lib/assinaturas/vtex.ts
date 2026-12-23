import "server-only";

/*
 * Leitura de assinaturas na VTEX. Credenciais SÓ no servidor.
 *
 * App key com o mínimo (License Manager, papel próprio):
 *  - Subscriptions › Subscription view only  → GET /api/rns/pub/subscriptions
 *  - Dynamic Storage › Read only documents   → Master Data AD (só postalCode)
 *  - Logistics › Logistics access › Logistics viewer → políticas de envio
 *    (src/lib/frete/sincronizar-politicas.ts)
 *
 * Nada aqui grava ou loga o corpo das respostas: quem consome passa tudo pela
 * projeção (projecao.ts) e descarta o resto.
 */

/** A VTEX devolve no máximo 15 assinaturas por página. */
export const TAMANHO_PAGINA = 15;

export function vtexConfig() {
  const account = process.env.VTEX_ACCOUNT;
  const appKey = process.env.VTEX_APP_KEY;
  const appToken = process.env.VTEX_APP_TOKEN;
  if (!account || !appKey || !appToken) {
    throw new Error("VTEX não configurada: defina VTEX_ACCOUNT, VTEX_APP_KEY e VTEX_APP_TOKEN (.env.local).");
  }
  const environment = process.env.VTEX_ENVIRONMENT || "vtexcommercestable";
  return {
    baseUrl: `https://${account}.${environment}.com.br`,
    appKey,
    appToken,
    timeoutMs: Number(process.env.VTEX_TIMEOUT_MS ?? 20_000),
    /** Hora (epoch ms) em que as leituras param com PrazoEsgotado. Null = sem limite. */
    limite: null as number | null,
  };
}

export type Config = ReturnType<typeof vtexConfig>;

/** O tempo da etapa acabou no meio de uma leitura: não é falha, a próxima etapa repete. */
export class PrazoEsgotado extends Error {}

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Corpo de uma resposta 2xx. Vazio = null: o Master Data responde 200 sem corpo
 * para documento que não existe mais (visto em 18/12/2026 no AD). JSON inválido
 * lança sem nova tentativa (a resposta não muda) e sem o corpo na mensagem.
 */
function lerCorpo<T>(texto: string, path: string): T | null {
  if (!texto.trim()) return null;
  try {
    return JSON.parse(texto) as T;
  } catch {
    throw new Error(`VTEX devolveu uma resposta que não é JSON em ${path}.`);
  }
}

/** Erros que devem parar a sincronização (credencial), não só pular o item. */
const ehRecusa = (err: unknown) => (err as Error)?.message?.startsWith("VTEX recusou");

/** GET com até 4 tentativas em 429/5xx/timeout. Lança com mensagem curta (sem corpo da resposta). */
export async function getVtex<T>(cfg: Config, path: string, params: Record<string, string>, headers: Record<string, string> = {}): Promise<{ status: number; body: T | null; total: number | null }> {
  const url = new URL(path, cfg.baseUrl);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  const resta = () => (cfg.limite == null ? Infinity : cfg.limite - Date.now());
  // Nunca espera além do limite: a Vercel cortaria a função sem salvar o andamento.
  const esperar = async (ms: number) => {
    if (ms >= resta()) throw new PrazoEsgotado(`O tempo da etapa acabou em ${path}.`);
    await espera(ms);
  };

  let ultimoErro = "";
  for (let tentativa = 1; tentativa <= 4; tentativa++) {
    if (resta() <= 0) throw new PrazoEsgotado(`O tempo da etapa acabou em ${path}.`);
    try {
      const res = await fetch(url, {
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "X-VTEX-API-AppKey": cfg.appKey,
          "X-VTEX-API-AppToken": cfg.appToken,
          ...headers,
        },
        cache: "no-store",
        signal: AbortSignal.timeout(Math.max(1, Math.min(cfg.timeoutMs, resta()))),
      });
      if (res.status === 404) return { status: 404, body: null, total: null };
      if (res.ok) {
        const total = Number.parseInt(res.headers.get("x-total-count") ?? "", 10);
        return { status: res.status, body: lerCorpo<T>(await res.text(), path), total: Number.isFinite(total) ? total : null };
      }
      if (res.status === 401 || res.status === 403) {
        throw new Error(`VTEX recusou a app key (${res.status}) em ${path}. Confira o papel no License Manager.`);
      }
      ultimoErro = `VTEX respondeu ${res.status} em ${path}`;
      if (res.status !== 429 && res.status < 500) throw new Error(ultimoErro);
      const retryAfter = Number(res.headers.get("retry-after"));
      await esperar(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 500 * 2 ** tentativa);
    } catch (err) {
      const e = err as Error;
      if (e instanceof PrazoEsgotado || e.message.startsWith("VTEX")) throw e;
      ultimoErro = e.name === "TimeoutError" ? `VTEX não respondeu em ${cfg.timeoutMs / 1000}s (${path})` : `Falha de rede na VTEX (${path}): ${e.message}`;
      await esperar(500 * 2 ** tentativa);
    }
  }
  throw new Error(ultimoErro);
}

/** Status da VTEX que o painel consulta ao vivo (aba Assinaturas). */
export type StatusConsulta = "ACTIVE" | "PAUSED";

/**
 * Uma página da lista filtrada por um status, com o total do filtro
 * (cabeçalho x-total-count). Conferido em 17/12/2026 na conta grupomantiqueira:
 *  - `size` acima de 15 é ignorado (volta 15);
 *  - `status` aceita UM valor (repetir o parâmetro vale só o primeiro; vírgula dá 400);
 *  - a ordem não é estável entre chamadas: a mesma página pode trazer itens
 *    diferentes, então paginação ao vivo pode repetir ou pular assinaturas.
 * Corpo bruto: passar pela projeção.
 */
export async function listarPorStatus(cfg: Config, status: StatusConsulta, pagina: number): Promise<{ itens: unknown[]; total: number | null }> {
  const { body, total } = await getVtex<unknown[]>(cfg, "/api/rns/pub/subscriptions", {
    page: String(pagina),
    size: String(TAMANHO_PAGINA),
    status,
  });
  return { itens: Array.isArray(body) ? body : [], total };
}

const idSeguro = (id: string) => /^[A-Za-z0-9_-]{1,64}$/.test(id);

/**
 * Uma assinatura pelo ID (para conferir as que não vieram na lista).
 * null = não existe mais na VTEX (404); undefined = ID fora do formato, não
 * consultado. Corpo bruto: passar pela projeção.
 */
export async function buscarAssinatura(cfg: Config, id: string): Promise<unknown | null | undefined> {
  if (!idSeguro(id)) return undefined;
  const { status, body } = await getVtex<unknown>(cfg, `/api/rns/pub/subscriptions/${id}`, {});
  return status === 404 ? null : body;
}

type DocEndereco = { id?: string; addressName?: string; postalCode?: string | null };

/**
 * CEP de cada endereço de entrega (Master Data AD), pedindo SÓ o postalCode.
 * O addressId da assinatura pode ser o `addressName` ou o `id` do documento AD:
 * busca pelos dois numa chamada; o que sobrar tenta pelo id do documento.
 */
export async function cepsDosEnderecos(cfg: Config, addressIds: string[]): Promise<Map<string, string | null>> {
  const ids = [...new Set(addressIds.filter(idSeguro))];
  const ceps = new Map<string, string | null>();
  if (!ids.length) return ceps;

  const where = ids.map((id) => `addressName="${id}" OR id="${id}"`).join(" OR ");
  const { body } = await getVtex<DocEndereco[]>(
    cfg,
    "/api/dataentities/AD/search",
    { _fields: "id,addressName,postalCode", _where: where },
    { "REST-Range": `resources=0-${Math.min(ids.length * 2, 100) - 1}` },
  );
  for (const doc of body ?? []) {
    for (const chave of [doc.addressName, doc.id]) if (chave && ids.includes(chave)) ceps.set(chave, doc.postalCode ?? null);
  }

  // Endereço apagado ou ilegível no Master Data: fica sem CEP ("Sem CEP" na aba),
  // não derruba a cópia. Só a recusa da app key (401/403) interrompe.
  for (const id of ids.filter((x) => !ceps.has(x))) {
    try {
      const { body: doc } = await getVtex<DocEndereco>(cfg, `/api/dataentities/AD/documents/${id}`, { _fields: "postalCode" });
      ceps.set(id, doc?.postalCode ?? null);
    } catch (err) {
      if (err instanceof PrazoEsgotado || ehRecusa(err)) throw err;
      console.warn("[assinaturas] CEP não lido no Master Data AD:", (err as Error).message);
      ceps.set(id, null);
    }
  }
  return ceps;
}
