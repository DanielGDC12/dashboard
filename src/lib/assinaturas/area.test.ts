// node --test src/lib/assinaturas/area.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { situacaoNaArea, type RuaArea } from "./area.ts";

const rua = (o: Partial<RuaArea>): RuaArea => ({ rua_id: 1, bairro_id: 10, cep: "05422000", dias: [2, 4], ativa_efetiva: true, ...o });
const ass = { tipo_endereco: "residential" as const, cep: "05422000", dia_entrega: 2 };

test("retirada e sem CEP não olham o cadastro", () => {
  assert.equal(situacaoNaArea({ ...ass, tipo_endereco: "pickup" }, [rua({})]).situacao, "RETIRADA");
  assert.equal(situacaoNaArea({ ...ass, cep: null }, [rua({})]).situacao, "SEM_CEP");
});

test("CEP sem rua no cadastro", () => {
  assert.deepEqual(situacaoNaArea(ass, [rua({ cep: "01001000" })]), { situacao: "FORA_DO_CADASTRO", ruaId: null, bairroId: null });
});

test("rua liberada com o dia da assinatura", () => {
  assert.deepEqual(situacaoNaArea(ass, [rua({})]), { situacao: "LIBERADA", ruaId: 1, bairroId: 10 });
});

test("dia fora da regra da rua, ou rua sem dias", () => {
  assert.equal(situacaoNaArea({ ...ass, dia_entrega: 5 }, [rua({})]).situacao, "DIA_FORA");
  assert.equal(situacaoNaArea(ass, [rua({ dias: [] })]).situacao, "DIA_FORA");
  assert.equal(situacaoNaArea(ass, [rua({ dias: null })]).situacao, "DIA_FORA");
});

test("sem dia conhecido na assinatura: vale a rua estar liberada com dias", () => {
  assert.equal(situacaoNaArea({ ...ass, dia_entrega: null }, [rua({})]).situacao, "LIBERADA");
});

test("rua fechada", () => {
  assert.equal(situacaoNaArea(ass, [rua({ ativa_efetiva: false })]).situacao, "FECHADA");
});

test("CEP de várias ruas do mesmo bairro que concordam: situação comum, sem rua", () => {
  assert.deepEqual(situacaoNaArea(ass, [rua({}), rua({ rua_id: 2 })]), { situacao: "LIBERADA", ruaId: null, bairroId: 10 });
});

test("CEP de várias ruas que discordam, ou de bairros diferentes: ambíguo", () => {
  assert.deepEqual(situacaoNaArea(ass, [rua({}), rua({ rua_id: 2, ativa_efetiva: false })]), { situacao: "CEP_AMBIGUO", ruaId: null, bairroId: 10 });
  assert.deepEqual(situacaoNaArea(ass, [rua({}), rua({ rua_id: 2, bairro_id: 11 })]), { situacao: "CEP_AMBIGUO", ruaId: null, bairroId: null });
});
