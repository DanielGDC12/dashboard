// node --test src/lib/assinaturas/ciclos.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { ciclosNaSemana } from "./ciclos.ts";

// Semana de seg 07/12/2026 a dom 13/12/2026
const INI = "2026-12-07";
const FIM = "2026-12-13";

test("semanal: um ciclo no dia, mesmo se o próximo já é na semana seguinte", () => {
  assert.deepEqual(ciclosNaSemana({ periodicidade: "WEEKLY", intervalo: 1, proximo_ciclo: "2026-12-15" }, INI, FIM), ["2026-12-08"]);
  assert.deepEqual(ciclosNaSemana({ periodicidade: "WEEKLY", intervalo: 1, proximo_ciclo: "2026-12-10" }, INI, FIM), ["2026-12-10"]);
});

test("quinzenal: só nas semanas da fase certa", () => {
  assert.deepEqual(ciclosNaSemana({ periodicidade: "WEEKLY", intervalo: 2, proximo_ciclo: "2026-12-22" }, INI, FIM), ["2026-12-08"]);
  assert.deepEqual(ciclosNaSemana({ periodicidade: "WEEKLY", intervalo: 2, proximo_ciclo: "2026-12-15" }, INI, FIM), []);
});

test("mensal: próximo ou último ciclo dentro da semana", () => {
  assert.deepEqual(ciclosNaSemana({ periodicidade: "MONTHLY", intervalo: 1, proximo_ciclo: "2027-01-07", ultimo_ciclo: "2026-12-07" }, INI, FIM), ["2026-12-07"]);
  assert.deepEqual(ciclosNaSemana({ periodicidade: "MONTHLY", intervalo: 1, proximo_ciclo: "2026-12-20" }, INI, FIM), []);
});

test("ciclo pulado não conta; sem próximo ciclo não conta", () => {
  assert.deepEqual(ciclosNaSemana({ periodicidade: "WEEKLY", intervalo: 1, proximo_ciclo: "2026-12-10", pula_proximo: true }, INI, FIM), []);
  assert.deepEqual(ciclosNaSemana({ periodicidade: "WEEKLY", intervalo: 1, proximo_ciclo: null }, INI, FIM), []);
});

test("a cada 21 dias (\"21 day\" = DAILY 21): só na semana da fase certa", () => {
  assert.deepEqual(ciclosNaSemana({ periodicidade: "DAILY", intervalo: 21, proximo_ciclo: "2026-12-30" }, INI, FIM), ["2026-12-09"]);
  assert.deepEqual(ciclosNaSemana({ periodicidade: "DAILY", intervalo: 21, proximo_ciclo: "2026-12-23" }, INI, FIM), []);
});

test("diária a cada 3 dias", () => {
  assert.deepEqual(ciclosNaSemana({ periodicidade: "DAILY", intervalo: 3, proximo_ciclo: "2026-12-09" }, INI, FIM), ["2026-12-09", "2026-12-12"]);
});
