/*
 * Testa, com a app key real, a consulta de faixas por CEP na VTEX. Só lê, na VTEX e
 * no banco: para cada política ativa, consulta um CEP que a cópia diz ter entrega e
 * um que diz não ter, e compara.
 *
 * Uso: node --env-file=.env scripts/frete/testar-leitura-vtex.ts
 */
import { createClient } from "@supabase/supabase-js";
import { interpretarResposta } from "../../src/lib/frete/leitura-faixas.ts";

const env = (n: string) => {
  const v = process.env[n]?.trim();
  if (!v) {
    console.error(`Falta ${n} (rode com --env-file=.env).`);
    process.exit(1);
  }
  return v;
};
const db = createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SECRET_KEY"), { auth: { persistSession: false, autoRefreshToken: false } });
const base = `https://${env("VTEX_ACCOUNT")}.${process.env.VTEX_ENVIRONMENT?.trim() || "vtexcommercestable"}.com.br`;
const headers = { Accept: "application/json", "X-VTEX-API-AppKey": env("VTEX_APP_KEY"), "X-VTEX-API-AppToken": env("VTEX_APP_TOKEN") };

const { data: politicas, error } = await db.from("tabela_frete").select("id, vtex_id, nome, uf").eq("ativa", true).order("uf").order("dia_semana");
if (error) throw new Error(`tabela_frete: ${error.message}`);

const CANDIDATOS: Record<string, string[]> = {
  RJ: ["20040002", "22793081", "24020005", "23900000", "28999999"],
  SP: ["01001000", "05001000", "08000000", "06000000", "19999999"],
};
let problemas = 0;
for (const p of politicas ?? []) {
  const { data: faixa, error: e } = await db.from("tabela_frete_faixa_cep").select("cep_inicio").eq("tabela_frete_id", p.id).order("cep_inicio").limit(1).single();
  if (e) throw new Error(`tabela_frete_faixa_cep: ${e.message}`);
  let fora: string | null = null;
  for (const cep of CANDIDATOS[p.uf] ?? []) {
    const { data: dentro, error: e2 } = await db.from("tabela_frete_faixa_cep").select("id").eq("tabela_frete_id", p.id).lte("cep_inicio", cep).gte("cep_fim", cep).limit(1);
    if (e2) throw new Error(`tabela_frete_faixa_cep: ${e2.message}`);
    if (!dentro?.length) {
      fora = cep;
      break;
    }
  }
  for (const [cep, esperado] of [[faixa.cep_inicio as string, true], [fora, false]] as const) {
    if (!cep) continue;
    const t = Date.now();
    const res = await fetch(`${base}/api/logistics/pvt/configuration/freights/${encodeURIComponent(p.vtex_id)}/${cep}/values`, { headers, signal: AbortSignal.timeout(20_000) });
    const texto = await res.text();
    let lido: string;
    try {
      lido = res.ok ? (interpretarResposta(cep, JSON.parse(texto)).tem ? "com entrega" : "sem entrega") : `HTTP ${res.status}`;
    } catch (err) {
      lido = `não entendida (${(err as Error).message})`;
    }
    const igual = lido === (esperado ? "com entrega" : "sem entrega");
    if (!igual) problemas++;
    console.log(`${igual ? "ok      " : "DIFERENTE"} ${p.uf} ${p.nome ?? p.vtex_id} · ${cep} · cópia: ${esperado ? "com" : "sem"} entrega · VTEX: ${lido} · ${Date.now() - t} ms`);
    if (!igual && lido !== "com entrega" && lido !== "sem entrega") console.log(`          resposta: ${texto.slice(0, 200) || "(vazia)"}`);
  }
}
console.log(problemas ? `\n${problemas} diferença(s). Mande esta saída para o Claude.` : "\nTudo certo: a VTEX responde como o painel espera.");
