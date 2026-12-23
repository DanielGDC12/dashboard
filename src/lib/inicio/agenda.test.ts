// node --test src/lib/inicio/agenda.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { montarAgenda, proximoCorte, type EntregasDoDia } from "./agenda.ts";

const p = (uf: string, dia: number, janelaDia: number | null) => ({ uf, dia, janelaDia, janelaFim: "23:59:00", valor: 7.9, prazo: 2 });
const POLITICAS = [p("SP", 1, 4), p("SP", 4, 2), p("RJ", 1, 4), p("RJ", 4, 2), p("RJ", 6, 4)];
// terça, 22/12/2026
const AGORA = { data: "2026-12-22", hora: "17:00" };

test("próximo corte: hoje, enquanto a janela não fecha", () => {
  assert.deepEqual(proximoCorte(POLITICAS, AGORA), {
    data: "2026-12-22",
    hora: "23:59",
    entregas: [{ data: "2026-12-24", ufs: ["SP", "RJ"] }],
  });
});

test("um corte pode fechar duas entregas (qui → sáb e seg)", () => {
  assert.deepEqual(proximoCorte(POLITICAS, { data: "2026-12-23", hora: "08:00" }), {
    data: "2026-12-24",
    hora: "23:59",
    entregas: [
      { data: "2026-12-26", ufs: ["RJ"] },
      { data: "2026-12-28", ufs: ["SP", "RJ"] },
    ],
  });
});

test("sem janela: sem corte", () => {
  assert.equal(proximoCorte([p("SP", 1, null)], AGORA), null);
});

test("agenda: corte com data, fechado ou aberto; dia sem política nem entrega sai", () => {
  const dias: EntregasDoDia[] = [
    { data: "2026-12-24", total: 5, porUf: { SP: 3, RJ: 2 } },
    { data: "2026-12-26", total: 1, porUf: { SP: 1 } },
    { data: "2026-12-27", total: 0, porUf: {} },
  ];
  const a = montarAgenda(dias, POLITICAS, { data: "2026-12-23", hora: "00:10" });
  assert.equal(a.length, 2);
  assert.deepEqual(a[0].cortes, [{ ufs: ["SP", "RJ"], data: "2026-12-22", hora: "23:59", fechado: true }]);
  assert.deepEqual(a[1].cortes, [{ ufs: ["RJ"], data: "2026-12-24", hora: "23:59", fechado: false }]);
  assert.deepEqual(a[1].semPolitica, ["SP"]);
});

test("feriado: a data fica sem corte e a entrega adiada leva o corte dela", () => {
  const politicas = [...POLITICAS.map((x) => ({ ...x, sabado: x.dia === 6 })), p("SP", 5, 3), p("RJ", 5, 3)];
  const natal = new Map([["2026-12-25", "Natal"]]);
  const vazio = (data: string): EntregasDoDia => ({ data, total: 0, porUf: {} });
  const agora = { data: "2026-12-24", hora: "10:00" };
  const a = montarAgenda(["2026-12-25", "2026-12-26", "2026-12-28", "2026-12-29"].map(vazio), politicas, agora, natal);
  assert.deepEqual(a.map((d) => [d.data, d.feriado]), [
    ["2026-12-25", "Natal"],
    ["2026-12-26", null],
    ["2026-12-28", null],
    ["2026-12-29", null],
  ]);
  assert.deepEqual(a[0].cortes, []);
  assert.deepEqual(a[1].cortes, []);
  assert.deepEqual(a[2].cortes, [
    { ufs: ["SP", "RJ"], data: "2026-12-23", hora: "23:59", fechado: true },
    { ufs: ["RJ"], data: "2026-12-24", hora: "23:59", fechado: false },
  ]);
  assert.deepEqual(a[3].cortes, [{ ufs: ["SP", "RJ"], data: "2026-12-24", hora: "23:59", fechado: false }]);
  assert.deepEqual(proximoCorte(politicas, agora, natal)?.entregas, [
    { data: "2026-12-28", ufs: ["RJ"] },
    { data: "2026-12-29", ufs: ["SP", "RJ"] },
  ]);
});
