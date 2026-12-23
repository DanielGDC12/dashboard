// node --test src/lib/iota/cobertura.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Base } from "../rascunho/impacto.ts";
import { gruposPorItem, type ItemCobertura } from "./cobertura.ts";

type S = "ATIVO" | "INATIVO";
// Cidade 1 (Ter/Sex): bairro 10 segue a cidade; bairro 20 tem Seg/Qua.
// Ruas 100 e 101 (fechada) no 10; 200 (segue) e 201 (própria: Sáb) no 20.
function base(cidade: S = "ATIVO"): Base {
  const rua = (id: number, bairro_id: number, status: S, segue_regra_bairro: boolean) => [id, { id, bairro_id, status, segue_regra_bairro }] as const;
  return {
    estadoAtivo: new Map([[1, true]]),
    cidades: new Map([[1, { status: cidade }]]),
    bairros: new Map([
      [10, { cidade_id: 1, status: "ATIVO" as const }],
      [20, { cidade_id: 1, status: "ATIVO" as const }],
    ]),
    ruas: new Map([rua(100, 10, "ATIVO", true), rua(101, 10, "INATIVO", true), rua(200, 20, "ATIVO", true), rua(201, 20, "ATIVO", false)]),
    dias: { CIDADE: new Map([[1, [2, 5]]]), BAIRRO: new Map([[20, [1, 3]]]), RUA: new Map([[201, [6]]]) },
  };
}
const status = (id: number, tipo: "CIDADE" | "BAIRRO" | "RUA", area: number, s: S): ItemCobertura => ({
  id, entidade_tipo: tipo, entidade_id: area, acao: s === "ATIVO" ? "ATIVAR" : "INATIVAR", valor_novo: { status: s },
});
const dias = (id: number, tipo: "CIDADE" | "BAIRRO" | "RUA", area: number, d: number[], extra = {}): ItemCobertura => ({
  id, entidade_tipo: tipo, entidade_id: area, acao: "DIAS", valor_novo: { dias: d, ...extra },
});
const obj = (b: Base, itens: ItemCobertura[]) => Object.fromEntries(gruposPorItem(b, itens));

test("dias da cidade só mexem nas ruas liberadas que herdam dela", () => {
  assert.deepEqual(obj(base(), [dias(1, "CIDADE", 1, [4])]), { 1: [{ dias: [4], ruaIds: [100] }] });
});

test("reabrir a cidade devolve a cada rua os dias dela", () => {
  assert.deepEqual(obj(base("INATIVO"), [status(1, "CIDADE", 1, "ATIVO")]), {
    1: [
      { dias: [2, 5], ruaIds: [100] },
      { dias: [1, 3], ruaIds: [200] },
      { dias: [6], ruaIds: [201] },
    ],
  });
});

test("reabrir a cidade com dias novos: cada rua sai por um item só", () => {
  assert.deepEqual(obj(base("INATIVO"), [status(1, "CIDADE", 1, "ATIVO"), dias(2, "CIDADE", 1, [4])]), {
    1: [
      { dias: [1, 3], ruaIds: [200] },
      { dias: [6], ruaIds: [201] },
    ],
    2: [{ dias: [4], ruaIds: [100] }],
  });
});

test("fechar a cidade vence os dias novos de um bairro na mesma publicação", () => {
  assert.deepEqual(obj(base(), [dias(1, "BAIRRO", 20, [4]), status(2, "CIDADE", 1, "INATIVO")]), {
    2: [{ dias: [], ruaIds: [100, 101, 200, 201] }],
  });
});

test("bairro que volta a seguir a cidade recebe os dias dela", () => {
  const itens = [dias(1, "BAIRRO", 20, [2, 5], { segue_regra_cidade: true }), dias(2, "CIDADE", 1, [4])];
  assert.deepEqual(obj(base(), itens), { 1: [{ dias: [4], ruaIds: [200] }], 2: [{ dias: [4], ruaIds: [100] }] });
});

test("rua com item próprio não sai pelo item do bairro", () => {
  assert.deepEqual(obj(base(), [dias(1, "BAIRRO", 20, [4]), status(2, "RUA", 200, "INATIVO")]), { 2: [{ dias: [], ruaIds: [200] }] });
});
