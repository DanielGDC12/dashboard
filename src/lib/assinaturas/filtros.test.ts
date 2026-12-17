// node --test src/lib/assinaturas/filtros.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { hrefAssinaturas, lerFiltros, limiteCep, temFiltro } from "./filtros.ts";

test("faixa de CEP: completo, com hífen e começo de CEP", () => {
  assert.equal(limiteCep("05400-000", "de"), "05400000");
  assert.equal(limiteCep("054", "de"), "05400000");
  assert.equal(limiteCep("054", "ate"), "05499999");
  assert.equal(limiteCep("", "de"), null);
  assert.equal(limiteCep("123456789", "ate"), null);
});

test("sem parâmetros: ativas, sem filtro, página 1", () => {
  const f = lerFiltros({});
  assert.deepEqual(f, { status: "ATIVA", plano: null, cepDe: null, cepAte: null, situacao: null, pagina: 1 });
  assert.equal(temFiltro(f), false);
  assert.equal(hrefAssinaturas(f), "/assinaturas");
});

test("lê todos os filtros e ignora valores inválidos", () => {
  const f = lerFiltros({ status: "pausadas", plano: "21", cep_de: "05400-000", cep_ate: "05499", situacao: "dia_fora", pagina: "3" });
  assert.deepEqual(f, { status: "PAUSADA", plano: "21_DIAS", cepDe: "05400000", cepAte: "05499999", situacao: "DIA_FORA", pagina: 3 });
  assert.equal(lerFiltros({ plano: "outra" }).plano, "OUTRA");
  const lixo = lerFiltros({ plano: "15", situacao: "qualquer", cep_de: "abc", pagina: "-2" });
  assert.deepEqual([lixo.plano, lixo.situacao, lixo.cepDe, lixo.pagina], [null, null, null, 1]);
});

test("faixa invertida é desvirada", () => {
  const f = lerFiltros({ cep_de: "059", cep_ate: "054" });
  assert.deepEqual([f.cepDe, f.cepAte], ["05400000", "05999999"]);
});

test("link: ida e volta, e trocar filtro volta à página 1", () => {
  const f = lerFiltros({ status: "pausadas", plano: "outra", cep_de: "01000", situacao: "liberada", pagina: "4" });
  const href = hrefAssinaturas(f, { pagina: 4 });
  assert.equal(href, "/assinaturas?status=pausadas&plano=outra&cep_de=01000-000&situacao=liberada&pagina=4");
  const volta = lerFiltros(Object.fromEntries(new URL(href, "http://x").searchParams));
  assert.deepEqual(volta, f);
  assert.equal(hrefAssinaturas(f, { status: "ATIVA" }), "/assinaturas?plano=outra&cep_de=01000-000&situacao=liberada");
});
