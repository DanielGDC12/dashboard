// node --test src/lib/rascunho/itens.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aplicarItens, estadoDaRua, type Base } from "./impacto.ts";
import { itensDaArea, mesclar } from "./itens.ts";

// Cidade 1 (Ter/Sex) › bairro 10 (segue a cidade) e bairro 20 (próprio: Seg/Qua)
function base(): Base {
  const rua = (id: number, bairro_id: number) => [id, { id, bairro_id, status: "ATIVO" as const, segue_regra_bairro: true }] as const;
  return {
    estadoAtivo: new Map([[1, true]]),
    cidades: new Map([[1, { status: "ATIVO" as const }]]),
    bairros: new Map([
      [10, { cidade_id: 1, status: "ATIVO" as const }],
      [20, { cidade_id: 1, status: "ATIVO" as const }],
    ]),
    ruas: new Map([rua(100, 10), rua(200, 20)]),
    dias: { CIDADE: new Map([[1, [2, 5]]]), BAIRRO: new Map([[20, [1, 3]]]), RUA: new Map() },
  };
}

test("dias da cidade: o bairro que segue muda junto, sem item próprio", () => {
  const b = base();
  const { novos } = mesclar(b, [], [{ tipo: "CIDADE", id: 1, status: "ATIVO", dias: [4] }]);
  assert.deepEqual(novos.map((i) => [i.entidade_tipo, i.acao]), [["CIDADE", "DIAS"]]);
  const depois = aplicarItens(b, novos);
  assert.deepEqual(estadoDaRua(depois, 100)?.dias, [4]);
  assert.deepEqual(estadoDaRua(depois, 200)?.dias, [1, 3]);
});

test("bairro que fica com os dias antigos da cidade ganha dias próprios", () => {
  const b = base();
  const { novos } = mesclar(b, [], [
    { tipo: "CIDADE", id: 1, status: "ATIVO", dias: [4] },
    { tipo: "BAIRRO", id: 10, status: "ATIVO", segueCidade: false, dias: [2, 5] },
  ]);
  assert.deepEqual(estadoDaRua(aplicarItens(b, novos), 100)?.dias, [2, 5]);
});

test("bairro volta a seguir a cidade com os dias já editados", () => {
  const b = base();
  const { novos } = mesclar(b, [], [
    { tipo: "BAIRRO", id: 20, status: "ATIVO", segueCidade: true, dias: [] },
    { tipo: "CIDADE", id: 1, status: "ATIVO", dias: [4] },
  ]);
  assert.deepEqual(novos.at(-1)?.valor_novo, { dias: [4], segue_regra_cidade: true });
  assert.deepEqual(estadoDaRua(aplicarItens(b, novos), 200), { ativa: true, dias: [4], origem: "CIDADE" });
});

test("fechar um bairro que segue a cidade não cria dias próprios, mesmo com a cidade mudada no rascunho", () => {
  const b = base();
  const atuais = mesclar(b, [], [{ tipo: "CIDADE", id: 1, status: "ATIVO", dias: [4] }]).novos;
  const { mantidos, novos } = mesclar(b, atuais, [{ tipo: "BAIRRO", id: 10, status: "INATIVO", segueCidade: true, dias: [] }]);
  assert.equal(mantidos.length, 1);
  assert.deepEqual(novos.map((i) => i.acao), ["INATIVAR"]);
});

test("voltar ao publicado não deixa item", () => {
  const b = base();
  assert.deepEqual(itensDaArea(b, { tipo: "CIDADE", id: 1, status: "ATIVO", dias: [5, 2] }), []);
  assert.deepEqual(itensDaArea(b, { tipo: "BAIRRO", id: 10, status: "ATIVO", segueCidade: true, dias: [] }), []);
  assert.deepEqual(itensDaArea(b, { tipo: "BAIRRO", id: 20, status: "ATIVO", segueCidade: false, dias: [3, 1] }), []);
});
