// node --test src/lib/rascunho/impacto.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aplicarItens,
  calcularImpacto,
  diaDaEntrega,
  estadoDaRua,
  proximoDia,
  resumoImpacto,
  tipoMudanca,
  type Base,
} from "./impacto.ts";

// Cidade 1 (SP, ativa, dias Ter/Sex) › bairro 10 (sem regra própria) e bairro 20 (Seg/Qua/Sex)
// Ruas: 100 e 101 no bairro 10; 200 (segue o bairro) e 201 (regra própria Sáb) no bairro 20.
function base(): Base {
  return {
    estadoAtivo: new Map([[1, true]]),
    cidades: new Map([[1, { status: "ATIVO" as const }]]),
    bairros: new Map([
      [10, { cidade_id: 1, status: "ATIVO" as const }],
      [20, { cidade_id: 1, status: "ATIVO" as const }],
    ]),
    ruas: new Map([
      [100, { id: 100, bairro_id: 10, status: "ATIVO" as const, segue_regra_bairro: true }],
      [101, { id: 101, bairro_id: 10, status: "INATIVO" as const, segue_regra_bairro: true }],
      [200, { id: 200, bairro_id: 20, status: "ATIVO" as const, segue_regra_bairro: true }],
      [201, { id: 201, bairro_id: 20, status: "ATIVO" as const, segue_regra_bairro: false }],
    ]),
    dias: {
      CIDADE: new Map([[1, [2, 5]]]),
      BAIRRO: new Map([[20, [1, 3, 5]]]),
      RUA: new Map([[201, [6]]]),
    },
  };
}

test("precedência Rua > Bairro > Cidade e status sem cascata", () => {
  const b = base();
  assert.deepEqual(estadoDaRua(b, 100), { ativa: true, dias: [2, 5], origem: "CIDADE" });
  assert.deepEqual(estadoDaRua(b, 101), { ativa: false, dias: [2, 5], origem: "CIDADE" });
  assert.deepEqual(estadoDaRua(b, 200), { ativa: true, dias: [1, 3, 5], origem: "BAIRRO" });
  assert.deepEqual(estadoDaRua(b, 201), { ativa: true, dias: [6], origem: "RUA" });
});

test("aplicarItens não altera a base", () => {
  const b = base();
  aplicarItens(b, [{ entidade_tipo: "BAIRRO", entidade_id: 10, acao: "INATIVAR", valor_novo: { status: "INATIVO" } }]);
  assert.equal(b.bairros.get(10)!.status, "ATIVO");
});

test("mudar os dias do bairro não mexe na rua com regra própria", () => {
  const depois = aplicarItens(base(), [{ entidade_tipo: "BAIRRO", entidade_id: 20, acao: "DIAS", valor_novo: { dias: [2, 4] } }]);
  assert.deepEqual(estadoDaRua(depois, 200)?.dias, [2, 4]);
  assert.deepEqual(estadoDaRua(depois, 201)?.dias, [6]);
});

test("rua volta a seguir o bairro", () => {
  const depois = aplicarItens(base(), [
    { entidade_tipo: "RUA", entidade_id: 201, acao: "DIAS", valor_novo: { dias: [1, 3, 5], segue_regra_bairro: true } },
  ]);
  assert.deepEqual(estadoDaRua(depois, 201), { ativa: true, dias: [1, 3, 5], origem: "BAIRRO" });
});

test("inativar a cidade: todas as assinaturas liberadas perdem a entrega", () => {
  const imp = calcularImpacto(
    base(),
    [{ entidade_tipo: "CIDADE", entidade_id: 1, acao: "INATIVAR", valor_novo: { status: "INATIVO" } }],
    [
      { id: 1, rua_id: 100, dia_entrega: 2 },
      { id: 2, rua_id: 101, dia_entrega: 2 }, // rua já fechada: sem impacto
      { id: 3, rua_id: 201, dia_entrega: 6 },
    ],
    3,
  );
  assert.deepEqual(
    imp.map((i) => [i.assinatura_id, i.tipo]),
    [
      [1, "PULA"],
      [3, "PULA"],
    ],
  );
});

test("ativar rua fechada não impacta assinaturas existentes", () => {
  const imp = calcularImpacto(
    base(),
    [{ entidade_tipo: "RUA", entidade_id: 101, acao: "ATIVAR", valor_novo: { status: "ATIVO" } }],
    [{ id: 2, rua_id: 101, dia_entrega: 2 }],
    3,
  );
  assert.equal(imp.length, 0);
});

test("dias da cidade: só quem herda da cidade e perdeu o dia", () => {
  const imp = calcularImpacto(
    base(),
    [{ entidade_tipo: "CIDADE", entidade_id: 1, acao: "DIAS", valor_novo: { dias: [4] } }],
    [
      { id: 1, rua_id: 100, dia_entrega: 2 }, // Ter → Qui
      { id: 4, rua_id: 200, dia_entrega: 1 }, // bairro com regra própria: fica
    ],
    1,
  );
  assert.deepEqual(imp, [{ assinatura_id: 1, rua_id: 100, tipo: "MUDA_DIA", dia_anterior: 2, dia_novo: 4 }]);
});

test("tipo da mudança na semana da vigência", () => {
  // vigência na quarta (3)
  assert.equal(tipoMudanca(1, 5, 3), "DUPLICA"); // seg já entregue, sex ainda vem
  assert.equal(tipoMudanca(4, 1, 3), "PULA"); // qui não vem mais, seg já passou
  assert.equal(tipoMudanca(4, 6, 3), "MUDA_DIA");
  assert.equal(tipoMudanca(1, 2, 3), "MUDA_DIA");
});

test("próximo dia em ciclo", () => {
  assert.equal(proximoDia(5, [2, 4]), 2);
  assert.equal(proximoDia(2, [2, 4]), 4);
  assert.equal(proximoDia(7, [1]), 1);
  assert.equal(proximoDia(3, []), null);
});

test("resumo", () => {
  const r = resumoImpacto([
    { assinatura_id: 1, rua_id: 1, tipo: "PULA", dia_anterior: 1, dia_novo: null },
    { assinatura_id: 2, rua_id: 1, tipo: "MUDA_DIA", dia_anterior: 1, dia_novo: 2 },
  ]);
  assert.deepEqual(r, { total: 2, PULA: 1, DUPLICA: 0, MUDA_DIA: 1 });
});

test("assinatura que já estava com o dia fora só conta se o dia efetivo mudar", () => {
  const b = base();
  const itens = [{ entidade_tipo: "BAIRRO" as const, entidade_id: 20, acao: "DIAS" as const, valor_novo: { dias: [2, 4] } }];
  const ass = [
    { id: 1, rua_id: 201, dia_entrega: 4 }, // rua com regra própria (Sáb): não muda com o bairro
    { id: 2, rua_id: 200, dia_entrega: 7 }, // Dom, fora de Seg/Qua/Sex: hoje cai na Seg; depois, na Ter
    { id: 3, rua_id: 200, dia_entrega: 2 }, // Ter, fora: hoje cai na Qua; depois, Ter
  ];
  const imp = calcularImpacto(b, itens, ass, 1);
  assert.deepEqual(imp.map((i) => [i.assinatura_id, i.dia_anterior, i.dia_novo]), [[2, 1, 2], [3, 3, 2]]);
});

test("dia da entrega pelo dia da compra e as janelas", () => {
  // janelas das políticas: entrega seg ← qui, ter ← sex, qua ← seg, qui ← ter, sex ← qua, sáb ← qui
  const janelas = new Map([[1, 4], [2, 5], [3, 1], [4, 2], [5, 3], [6, 4]]);
  const a = (dia_compra: number) => ({ id: 1, rua_id: 1, dia_entrega: null, dia_compra });
  assert.equal(diaDaEntrega(a(4), [1, 3, 5], janelas), 1); // pedido qui → seg
  assert.equal(diaDaEntrega(a(1), [1, 3, 5], janelas), 3); // pedido seg → qua
  assert.equal(diaDaEntrega(a(7), [1, 3, 5], janelas), 3); // dom: próxima janela (seg) → qua
  assert.equal(diaDaEntrega(a(4), [1, 6], janelas), 6); // qui serve sáb e seg: a mais próxima
  assert.equal(diaDaEntrega(a(1), [4], janelas), 4); // só qui (janela ter)
  assert.equal(diaDaEntrega({ id: 1, rua_id: 1, dia_entrega: 2 }, [4]), 4); // sem janelas: próximo dia
});
