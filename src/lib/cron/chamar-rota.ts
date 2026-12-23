/*
 * Uma rota do cron chamando outra (ou ela mesma, para a próxima etapa).
 *
 * O cron pode entrar pelo endereço do deployment (xxx-hash.vercel.app). Com a
 * proteção de deployments ligada, uma chamada a esse endereço é barrada; se for
 * desviada para a tela de login, o fetch segue o desvio e recebe 200: parece
 * sucesso, mas a rota nunca roda. Por isso a chamada usa primeiro o domínio de
 * produção, não segue redirecionamento e só aceita o 202 das rotas do cron.
 */

type Ambiente = Record<string, string | undefined>;

const ESPERA_MS = 20_000;

/** Endereços a tentar, em ordem: domínio de produção e o da própria requisição. */
export function origensDaRota(origem: string, env: Ambiente = process.env): string[] {
  const producao = env.VERCEL_ENV === "production" ? env.VERCEL_PROJECT_PRODUCTION_URL : undefined;
  return [...new Set([...(producao ? [`https://${producao}`] : []), origem])];
}

/**
 * GET em `caminho` com o CRON_SECRET. Lança se nenhum endereço responder 202.
 * Sem resposta (rede ou tempo), não tenta outro: a rota pode ter começado, e
 * duas etapas rodariam juntas.
 */
export async function chamarRotaCron(origem: string, caminho: string, env: Ambiente = process.env): Promise<void> {
  if (!env.CRON_SECRET) throw new Error("CRON_SECRET não definido");
  const headers = { authorization: `Bearer ${env.CRON_SECRET}` };

  const recusas: string[] = [];
  for (const base of origensDaRota(origem, env)) {
    const url = new URL(caminho, base);
    const res = await fetch(url, { headers, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(ESPERA_MS) });
    if (res.status === 202) return;
    recusas.push(`HTTP ${res.status} em ${url.host}`);
  }
  throw new Error(recusas.join("; "));
}
