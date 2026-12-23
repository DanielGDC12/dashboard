// node --test src/lib/assinaturas/entregas.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { dataDaEntrega, entregasNoPeriodo } from "./entregas.ts";

// Janelas de SP: seg ← qui, ter ← sex, qua ← seg, qui ← ter, sex ← qua
const SP = new Map([[1, { dia: 4 }], [2, { dia: 5 }], [3, { dia: 1 }], [4, { dia: 2 }], [5, { dia: 3 }]]);
// RJ: sáb e seg ← qui
const RJ = new Map([[6, { dia: 4, sabado: true }], [1, { dia: 4, sabado: false }]]);
const NATAL = new Set(["2026-12-25"]);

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

test("feriado no dia da entrega ou no caminho adia para o próximo dia útil", () => {
  assert.equal(dataDaEntrega("2026-12-22", 4, SP, NATAL), "2026-12-24"); // antes do feriado: não muda
  assert.equal(dataDaEntrega("2026-12-23", 5, SP, NATAL), "2026-12-28"); // sex 25 → seg 28
  assert.equal(dataDaEntrega("2026-12-24", 1, SP, NATAL), "2026-12-29"); // sex não conta: seg 28 → ter 29
  assert.equal(dataDaEntrega("2026-12-24", 6, RJ, NATAL), "2026-12-28"); // sáb vira o 1º dia útil; dom não conta
});

test("feriado no dia da janela, no fim de semana ou em política que entrega em feriado não adia", () => {
  assert.equal(dataDaEntrega("2026-12-25", 2, SP, NATAL), "2026-12-29");
  assert.equal(dataDaEntrega("2026-12-24", 1, SP, new Set(["2026-12-26", "2026-12-27"])), "2026-12-28");
  assert.equal(dataDaEntrega("2026-12-23", 5, new Map([[5, { dia: 3, feriado: true }]]), NATAL), "2026-12-25");
});

test("sem janela conhecida: feriado no dia da entrega vai para o próximo dia útil", () => {
  assert.equal(dataDaEntrega("2026-12-23", 5, undefined, NATAL), "2026-12-28");
});

test("no período: a entrega adiada sai da semana do feriado e entra na seguinte", () => {
  const a = { periodicidade: "WEEKLY", intervalo: 2, proximo_ciclo: "2026-12-23", dia_entrega: 5 };
  assert.deepEqual(entregasNoPeriodo(a, "2026-12-21", "2026-12-27", SP, NATAL), []);
  assert.deepEqual(entregasNoPeriodo(a, "2026-12-28", "2027-01-03", SP, NATAL), ["2026-12-28"]);
});

test("ciclo pulado não gera entrega", () => {
  const a = { periodicidade: "WEEKLY", intervalo: 1, proximo_ciclo: "2026-12-10", dia_entrega: 1, pula_proximo: true };
  assert.deepEqual(entregasNoPeriodo(a, "2026-12-14", "2026-12-20", SP), []);
});
