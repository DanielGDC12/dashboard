import { test } from "node:test";
import assert from "node:assert/strict";
import { aplicacaoVtex, eventoDe, paraPoliticaDeTeste, type PoliticaEnvio } from "./aplicacao.ts";

const politicas: PoliticaEnvio[] = [
  { vtex_id: "1acc656", uf: "SP", dia_semana: 1 },
  { vtex_id: "158ee71", uf: "SP", dia_semana: 2 },
  { vtex_id: "11a93e5", uf: "SP", dia_semana: 3 },
  { vtex_id: "1acc65", uf: "RJ", dia_semana: 1 },
  { vtex_id: "1e539e6", uf: "RJ", dia_semana: 6 },
];
const faixas = [{ inicio: "01001000", fim: "01001005" }];

test("DEFINIR_DIAS inclui nos dias novos e remove dos outros dias da mesma UF", () => {
  const r = aplicacaoVtex({ acao: "DEFINIR_DIAS", uf: "SP", diasDepois: [3, 1], politicas, faixas });
  assert.deepEqual(r.incluir_em, [
    { vtex_id: "1acc656", dia: "SEG" },
    { vtex_id: "11a93e5", dia: "QUA" },
  ]);
  assert.deepEqual(r.remover_de, [{ vtex_id: "158ee71", dia: "TER" }]);
  assert.deepEqual(r.faixas_cep, faixas);
});

test("DESATIVAR remove de todas as políticas da UF e não toca na outra UF", () => {
  const r = aplicacaoVtex({ acao: "DESATIVAR", uf: "RJ", diasDepois: [1], politicas, faixas });
  assert.deepEqual(r.incluir_em, []);
  assert.deepEqual(r.remover_de.map((p) => p.vtex_id), ["1acc65", "1e539e6"]);
});

test("IDs parecidos entre UFs não se misturam", () => {
  const r = aplicacaoVtex({ acao: "ATIVAR", uf: "RJ", diasDepois: [1], politicas, faixas });
  assert.deepEqual(r.incluir_em, [{ vtex_id: "1acc65", dia: "SEG" }]);
});

test("dia sem política na UF é erro (sábado em SP)", () => {
  assert.throws(() => aplicacaoVtex({ acao: "DEFINIR_DIAS", uf: "SP", diasDepois: [6], politicas, faixas }), /SAB em SP/);
});

test("UF sem políticas é erro", () => {
  assert.throws(() => aplicacaoVtex({ acao: "ATIVAR", uf: "MG", diasDepois: [1], politicas, faixas }), /MG/);
});

test("política de teste: inclui ou remove só na política de teste", () => {
  const def = aplicacaoVtex({ acao: "DEFINIR_DIAS", uf: "SP", diasDepois: [2], politicas, faixas });
  const t1 = paraPoliticaDeTeste(def, "16d9986");
  assert.deepEqual(t1.incluir_em, [{ vtex_id: "16d9986", dia: "TER" }]);
  assert.deepEqual(t1.remover_de, []);
  const des = aplicacaoVtex({ acao: "DESATIVAR", uf: "SP", diasDepois: [], politicas, faixas });
  const t2 = paraPoliticaDeTeste(des, "16d9986");
  assert.deepEqual(t2.incluir_em, []);
  assert.deepEqual(t2.remover_de.map((p) => p.vtex_id), ["16d9986"]);
});

test("tipo de evento: ATIVAR → CREATE, DEFINIR_DIAS → UPDATE, DESATIVAR → DELETE", () => {
  assert.equal(eventoDe("ATIVAR", false), "CREATE");
  assert.equal(eventoDe("DEFINIR_DIAS", false), "UPDATE");
  assert.equal(eventoDe("DESATIVAR", true), "DELETE");
  assert.equal(eventoDe("DEFINIR_DIAS", true), "DELETE");
});
