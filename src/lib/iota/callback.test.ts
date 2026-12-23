import { test } from "node:test";
import assert from "node:assert/strict";
import { callbackSchema, resultadoPorItem, resumoErros, tentativaDaChave, tokenConfere } from "./callback.ts";

const exemplo = {
  schema_version: "2.0",
  publicacao_id: "45",
  chave_idempotencia: "mtq-frete-45-t1",
  protocolo: "abc",
  modo: "REAL",
  status: "PARCIAL",
  concluido_em: "2026-12-21T19:42:10-03:00",
  itens: [
    { seq: 1, item_id: "101", status: "SUCESSO", mensagem: null, vtex: { linhas_incluidas: 1 } },
    { seq: 2, item_id: "102", status: "ERRO", mensagem: "VTEX 429" },
  ],
};

test("aceita o exemplo da especificação", () => {
  const r = callbackSchema.safeParse(exemplo);
  assert.ok(r.success);
  assert.equal(resumoErros(r.data), "item 102: VTEX 429");
});

test("item em várias linhas só vale SUCESSO se todas deram certo", () => {
  const itens = [
    { seq: 1, item_id: "101", status: "SUCESSO" },
    { seq: 2, item_id: "101", status: "ERRO", mensagem: "VTEX 429" },
    { seq: 3, item_id: "102", status: "SUCESSO" },
  ];
  assert.deepEqual(resultadoPorItem(callbackSchema.parse({ ...exemplo, itens })), [
    { item_id: "101", status: "ERRO", seq: 1 },
    { item_id: "102", status: "SUCESSO", seq: 3 },
  ]);
});

test("recusa status desconhecido", () => {
  assert.equal(callbackSchema.safeParse({ ...exemplo, status: "OK" }).success, false);
});

test("token", () => {
  assert.equal(tokenConfere("segredo", "segredo"), true);
  assert.equal(tokenConfere("segred", "segredo"), false);
  assert.equal(tokenConfere(null, "segredo"), false);
  assert.equal(tokenConfere("x", undefined), false);
});

test("tentativa da chave", () => {
  assert.equal(tentativaDaChave("mtq-frete-45-t2"), 2);
  assert.equal(tentativaDaChave("outra"), null);
});
