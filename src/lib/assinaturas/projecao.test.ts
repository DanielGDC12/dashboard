// node --test src/lib/assinaturas/projecao.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CAMPOS_GRAVADOS,
  assinaturaVtexSchema,
  dataSP,
  diaDaSemana,
  normalizarCep,
  projetarAssinatura,
  rotuloFrequencia,
} from "./projecao.ts";

// Formato da resposta de GET /api/rns/pub/subscriptions (exemplo da doc da VTEX),
// com dados pessoais de propósito.
const vtex = {
  id: "F35A8B497EA9E5A6D8F3778CBBA4C9E3",
  customerId: "5aff33ec-5302-4580-a4ed-be9aa32ba3db",
  customerEmail: "cliente.real@email.com",
  title: "Ovos da Maria",
  status: "ACTIVE",
  isSkipped: false,
  nextPurchaseDate: "2026-12-10T12:00:00Z",
  lastPurchaseDate: "2026-12-03T00:00:00Z",
  plan: {
    id: "mantiqueira.assinatura.semanal",
    frequency: { periodicity: "WEEKLY", interval: 1 },
    validity: { begin: "2026-01-01T00:00:00Z", end: null },
    purchaseDay: "Thursday",
  },
  shippingAddress: { addressId: "5028945524109", addressType: "residential" },
  purchaseSettings: {
    paymentMethod: { paymentAccountId: "B2BBDD0F2E4B47FC9E48D2DA99C318EF", paymentSystem: "2", installments: 1 },
    currencyCode: "BRL",
    selectedSla: "Normal",
  },
  cycleCount: 9,
  items: [{ id: "0213AB41", skuId: "9", quantity: 1, priceAtSubscriptionDate: 36.9 }],
  customData: { observacao: "Portão azul, falar com a Maria" },
};

const PESSOAIS = [
  "5aff33ec-5302-4580-a4ed-be9aa32ba3db",
  "cliente.real@email.com",
  "Ovos da Maria",
  "5028945524109",
  "B2BBDD0F2E4B47FC9E48D2DA99C318EF",
  "Portão azul",
  "36.9",
];

test("projeção grava só os campos permitidos e nenhum dado pessoal", () => {
  const a = assinaturaVtexSchema.parse(vtex);
  const linha = projetarAssinatura(a, "05415-030", 42);
  assert.deepEqual(Object.keys(linha).sort(), [...CAMPOS_GRAVADOS].sort());
  const json = JSON.stringify(linha);
  for (const p of PESSOAIS) assert.ok(!json.includes(p), `vazou: ${p}`);
});

test("projeção: semanal de quinta", () => {
  const linha = projetarAssinatura(assinaturaVtexSchema.parse(vtex), "05415-030", 42);
  assert.deepEqual(linha, {
    vtex_subscription_id: "F35A8B497EA9E5A6D8F3778CBBA4C9E3",
    status: "ATIVA",
    frequencia: "SEMANAL",
    plano_id: "mantiqueira.assinatura.semanal",
    periodicidade: "WEEKLY",
    intervalo: 1,
    dia_entrega: 4,
    proximo_ciclo: "2026-12-10",
    ultimo_ciclo: "2026-12-02", // 03/12 00:00 UTC = 02/12 21:00 em SP
    pula_proximo: false,
    tipo_endereco: "residential",
    cep: "05415030",
    rua_id: 42,
  });
});

test("retirada e CEP mascarado não gravam CEP nem rua", () => {
  const pickup = assinaturaVtexSchema.parse({ ...vtex, shippingAddress: { addressId: "pp-1", addressType: "pickup" } });
  assert.equal(projetarAssinatura(pickup, "05415030", 42).cep, null);
  assert.equal(projetarAssinatura(pickup, "05415030", 42).rua_id, null);
  const mascarado = projetarAssinatura(assinaturaVtexSchema.parse(vtex), "2****-0**", 42);
  assert.equal(mascarado.cep, null);
  assert.equal(mascarado.rua_id, null);
});

test("status e frequências", () => {
  const st = (s: string) => projetarAssinatura(assinaturaVtexSchema.parse({ ...vtex, status: s }), null, null).status;
  assert.deepEqual(["ACTIVE", "PAUSED", "CANCELED", "EXPIRED", "MISSING"].map(st), [
    "ATIVA",
    "PAUSADA",
    "CANCELADA",
    "EXPIRADA",
    "INCOMPLETA",
  ]);
  assert.equal(assinaturaVtexSchema.safeParse({ ...vtex, status: "OUTRO" }).success, false);
  assert.equal(rotuloFrequencia("WEEKLY", 2), "QUINZENAL");
  assert.equal(rotuloFrequencia("DAILY", 14), "QUINZENAL");
  assert.equal(rotuloFrequencia("MONTHLY", 1), "MENSAL");
  assert.equal(rotuloFrequencia("MONTHLY", 3), "OUTRA");
  assert.equal(rotuloFrequencia(null, null), "OUTRA");
});

test("mensal usa o dia da semana do próximo ciclo", () => {
  const mensal = assinaturaVtexSchema.parse({
    ...vtex,
    nextPurchaseDate: "2026-12-07T12:00:00Z", // segunda
    plan: { ...vtex.plan, frequency: { periodicity: "MONTHLY", interval: 1 }, purchaseDay: "7" },
  });
  const linha = projetarAssinatura(mensal, "05415030", 1);
  assert.equal(linha.frequencia, "MENSAL");
  assert.equal(linha.dia_entrega, 1);
});

test("auxiliares", () => {
  assert.equal(diaDaSemana("Sunday"), 7);
  assert.equal(diaDaSemana("terça-feira"), 2);
  assert.equal(diaDaSemana("Not_Applicable"), null);
  assert.equal(dataSP("2026-12-08T02:00:00Z"), "2026-12-07");
  assert.equal(dataSP("lixo"), null);
  assert.equal(normalizarCep("01310-100"), "01310100");
  assert.equal(normalizarCep("0131010"), null);
});
