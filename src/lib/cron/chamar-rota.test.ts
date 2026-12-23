import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { chamarRotaCron, origensDaRota } from "./chamar-rota.ts";

const DEPLOY = "https://painel-abc123.vercel.app";
const PROD = { CRON_SECRET: "s", VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "painel.exemplo.com" };
const original = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = original;
});

function simular(respostas: Record<string, number>) {
  const chamadas: { url: string; init: RequestInit }[] = [];
  globalThis.fetch = (async (url: URL, init: RequestInit) => {
    chamadas.push({ url: String(url), init });
    return new Response(null, { status: respostas[url.host] });
  }) as typeof fetch;
  return chamadas;
}

test("em produção, o domínio de produção vem antes do endereço do deployment", () => {
  assert.deepEqual(origensDaRota(DEPLOY, PROD), ["https://painel.exemplo.com", DEPLOY]);
  assert.deepEqual(origensDaRota(DEPLOY, { ...PROD, VERCEL_ENV: "preview" }), [DEPLOY]);
  assert.deepEqual(origensDaRota("http://localhost:3000", {}), ["http://localhost:3000"]);
});

test("202 encerra na primeira tentativa, com o segredo e sem seguir redirecionamento", async () => {
  const chamadas = simular({ "painel.exemplo.com": 202 });
  await chamarRotaCron(DEPLOY, "/api/cron/x?continuar=7", PROD);
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].url, "https://painel.exemplo.com/api/cron/x?continuar=7");
  assert.equal(chamadas[0].init.redirect, "manual");
  assert.equal((chamadas[0].init.headers as Record<string, string>).authorization, "Bearer s");
});

test("se o domínio de produção não aceita, tenta o endereço da requisição", async () => {
  const chamadas = simular({ "painel.exemplo.com": 308, "painel-abc123.vercel.app": 202 });
  await chamarRotaCron(DEPLOY, "/x", PROD);
  assert.equal(chamadas.length, 2);
});

test("tela de login (200) ou redirecionamento não contam como etapa iniciada", async () => {
  simular({ "painel.exemplo.com": 200, "painel-abc123.vercel.app": 302 });
  await assert.rejects(chamarRotaCron(DEPLOY, "/x", PROD), /HTTP 200 em painel\.exemplo\.com; HTTP 302 em painel-abc123/);
});

test("sem resposta, não tenta outro endereço (a etapa pode ter começado)", async () => {
  let n = 0;
  globalThis.fetch = (async () => {
    n += 1;
    throw new Error("tempo esgotado");
  }) as typeof fetch;
  await assert.rejects(chamarRotaCron(DEPLOY, "/x", PROD), /tempo esgotado/);
  assert.equal(n, 1);
});
