// node --test src/lib/frete/leitura-faixas.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { cepsResolvidos, interpretarResposta } from "./leitura-faixas.ts";

const linha = (zipCodeStart: string, zipCodeEnd: string, restrictedFreights: string[] | null = []) => ({
  zipCodeStart,
  zipCodeEnd,
  restrictedFreights,
  weightStart: 1800,
  weightEnd: 1000000,
  absoluteMoneyCost: 6.5,
  timeCost: "2.00:00:00",
});

test("lista vazia = fora da política; faixa que contém o CEP = dentro", () => {
  assert.equal(interpretarResposta("20040002", []).tem, false);
  assert.equal(interpretarResposta("20040002", [linha("20040000", "20040010")]).tem, true);
  assert.equal(interpretarResposta("20040002", [linha("20040002", "20040002", null)]).tem, true);
});

test("CEP de SP sem o zero à esquerda e com hífen", () => {
  assert.equal(interpretarResposta("01001000", [linha("1001000", "01002-010")]).tem, true);
});

test("CEP bloqueado não tem entrega, a não ser que outra faixa atenda", () => {
  assert.equal(interpretarResposta("20040002", [linha("20040000", "20040010", ["20040002"])]).tem, false);
  assert.equal(interpretarResposta("20040002", [linha("20040000", "20040010", ["20040002"]), linha("20040002", "20040002")]).tem, true);
});

test("resposta que não dá para entender lança, nunca vira 'sem entrega'", () => {
  for (const corpo of [null, undefined, {}, { error: "x" }, "", [{ zipCodeStart: "", zipCodeEnd: null }]]) {
    assert.throws(() => interpretarResposta("20040002", corpo));
  }
  assert.throws(() => interpretarResposta("20040002", [linha("20050000", "20050010")]), /não contêm/);
});

test("uma resposta resolve os vizinhos da mesma faixa, menos os bloqueados", () => {
  const { linhas } = interpretarResposta("20040002", [linha("20040000", "20040010", ["20040005"])]);
  assert.deepEqual(cepsResolvidos(linhas, ["20039999", "20040000", "20040005", "20040010", "20040011"]), ["20040000", "20040010"]);
});
