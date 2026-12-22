// node --test src/lib/assinaturas/entregas.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { dataDaEntrega, entregasNoPeriodo } from "./entregas.ts";

// Janelas de SP: seg ← qui, ter ← sex, qua ← seg, qui ← ter, sex ← qua
const SP = new Map([[1, 4], [2, 5], [3, 1], [4, 2], [5, 3]]);

test("pedido no dia da janela: entrega no dia da política", () => {
  assert.equal(dataDaEntrega("2026-12-07", 3, SP), "2026-12-09"); // seg → qua
  assert.equal(dataDaEntrega("2026-12-10", 1, SP), "2026-12-14"); // qui → seg seguinte
});

test("pedido depois da janela espera a da semana seguinte", () => {
  // qua 09/12, rua só com quinta (janela ter): janela 15/12, entrega 17/12 e não 10/12
  assert.equal(dataDaEntrega("2026-12-09", 4, SP), "2026-12-17");
});

test("sem janela conhecida: próximo dia de entrega; sem dia: a data do pedido", () => {
  assert.equal(dataDaEntrega("2026-12-09", 5), "2026-12-11");
  assert.equal(dataDaEntrega("2026-12-09", null, SP), "2026-12-09");
});

test("semanal: uma entrega por semana, no dia da entrega", () => {
  const a = { periodicidade: "WEEKLY", intervalo: 1, proximo_ciclo: "2026-12-17", dia_entrega: 1 };
  assert.deepEqual(entregasNoPeriodo(a, "2026-12-07", "2026-12-13", SP), ["2026-12-07"]);
  assert.deepEqual(entregasNoPeriodo(a, "2026-12-10", "2026-12-16", SP), ["2026-12-14"]);
});

test("quinzenal: pedido da semana anterior entrega nesta", () => {
  const a = { periodicidade: "WEEKLY", intervalo: 2, proximo_ciclo: "2026-12-10", dia_entrega: 1 };
  assert.deepEqual(entregasNoPeriodo(a, "2026-12-07", "2026-12-13", SP), []);
  assert.deepEqual(entregasNoPeriodo(a, "2026-12-14", "2026-12-20", SP), ["2026-12-14"]);
});

test("ciclo pulado não gera entrega", () => {
  const a = { periodicidade: "WEEKLY", intervalo: 1, proximo_ciclo: "2026-12-10", dia_entrega: 1, pula_proximo: true };
  assert.deepEqual(entregasNoPeriodo(a, "2026-12-14", "2026-12-20", SP), []);
});
