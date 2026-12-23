// node --test src/lib/territorio/comparacao.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { divergenciaVtex, situacaoConferencia } from "./comparacao.ts";

test("mesmos dias = sem divergência, em qualquer ordem", () => {
  assert.equal(divergenciaVtex({ liberada: true, dias: [5, 1, 3], vtexDias: [1, 3, 5] }), null);
  assert.equal(divergenciaVtex({ liberada: false, dias: [], vtexDias: [] }), null);
});

test("rua fechada: os dias cadastrados não contam", () => {
  assert.equal(divergenciaVtex({ liberada: false, dias: [1, 3], vtexDias: [] }), null);
  assert.equal(divergenciaVtex({ liberada: false, dias: [1], vtexDias: [1] }), "COM_VTEX");
});

test("rua liberada: sem entrega na VTEX ou em dias diferentes", () => {
  assert.equal(divergenciaVtex({ liberada: true, dias: [2], vtexDias: [] }), "SEM_VTEX");
  assert.equal(divergenciaVtex({ liberada: true, dias: [2], vtexDias: [4] }), "DIAS");
  assert.equal(divergenciaVtex({ liberada: true, dias: [2], vtexDias: [2, 6] }), "DIAS");
  assert.equal(divergenciaVtex({ liberada: true, dias: [2, 6], vtexDias: [2] }), "DIAS");
  assert.equal(divergenciaVtex({ liberada: true, dias: [], vtexDias: [2] }), "DIAS");
});

test("a conferência só vale com tabelas importadas depois da versão", () => {
  const base = { aplicadaEm: "2026-12-20T15:00:00Z", vigencia: "2026-12-20", hoje: "2026-12-23", tabelasEm: "2026-12-21T12:00:00Z" };
  assert.equal(situacaoConferencia(base), "CONFERIDA");
  assert.equal(situacaoConferencia({ ...base, tabelasEm: "2026-12-20T14:59:00Z" }), "TABELAS_ANTIGAS");
  assert.equal(situacaoConferencia({ ...base, tabelasEm: null }), "TABELAS_ANTIGAS");
  assert.equal(situacaoConferencia({ ...base, aplicadaEm: null }), "SEM_RESULTADO");
  assert.equal(situacaoConferencia({ ...base, vigencia: "2026-12-24" }), "VIGENCIA_FUTURA");
  // vigência já chegou, mas as tabelas são de antes dela (meia-noite em São Paulo = 03:00Z)
  assert.equal(situacaoConferencia({ ...base, vigencia: "2026-12-22" }), "TABELAS_ANTIGAS");
  assert.equal(situacaoConferencia({ ...base, vigencia: "2026-12-22", tabelasEm: "2026-12-22T03:00:00Z" }), "CONFERIDA");
});
