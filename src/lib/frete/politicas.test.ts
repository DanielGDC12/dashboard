// node --test src/lib/frete/politicas.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aplicarPolitica, diaDeEntrega, type PoliticaVtex } from "./politicas.ts";

const UTEIS = { sabado: false, domingo: false };

// Políticas lidas no admin em 18/12/2026: janela + 2 dias úteis.
test("janela + 2 dias úteis dá o dia de cada política", () => {
  assert.equal(diaDeEntrega(4, 2, UTEIS), 1); // qui → seg (Segunda)
  assert.equal(diaDeEntrega(5, 2, UTEIS), 2); // sex → ter (Terça)
  assert.equal(diaDeEntrega(1, 2, UTEIS), 3); // seg → qua (Quarta)
  assert.equal(diaDeEntrega(2, 2, UTEIS), 4); // ter → qui (Quinta)
  assert.equal(diaDeEntrega(3, 2, UTEIS), 5); // qua → sex (Sexta)
  assert.equal(diaDeEntrega(4, 2, { sabado: true, domingo: false }), 6); // qui → sáb (Sábado RJ)
});

test("domingo só conta quando ligado; prazo fracionado arredonda para cima", () => {
  assert.equal(diaDeEntrega(5, 1, UTEIS), 1);
  assert.equal(diaDeEntrega(6, 1, { sabado: true, domingo: true }), 7);
  assert.equal(diaDeEntrega(3, 1.5, UTEIS), 5);
  assert.equal(diaDeEntrega(3, 0, UTEIS), 3);
});

const politica = (p: Partial<PoliticaVtex> = {}): PoliticaVtex => ({
  id: "1e539e6",
  name: "Sábado RJ",
  isActive: true,
  additionalTime: "00:00:00",
  weekendAndHolidays: { saturday: true, sunday: false },
  shippingHoursSettings: { shippingHours: [{ dayOfWeek: 4, openingTime: "08:00:00", closingTime: "23:59:00" }] },
  ...p,
});

test("aplica janela, sábado e dia calculado", () => {
  const r = aplicarPolitica({ vtex_id: "1e539e6", dia_semana: 6, prazo_dias: "2.00" }, politica());
  assert.deepEqual(r, {
    nome: "Sábado RJ",
    ativa: true,
    sabado: true,
    entrega_feriado: false,
    janela_dia: 4,
    janela_inicio: "08:00:00",
    janela_fim: "23:59:00",
    dia_semana: 6,
    aviso: null,
  });
});

test("janela mudou na VTEX: o dia acompanha e fica o aviso", () => {
  const p = politica({ weekendAndHolidays: { saturday: false }, shippingHoursSettings: { shippingHours: [{ dayOfWeek: 0, openingTime: "08:00", closingTime: "23:59" }] } });
  const r = aplicarPolitica({ vtex_id: "1e539e6", dia_semana: 6, prazo_dias: 2 }, p);
  assert.equal(r.janela_dia, 7);
  assert.equal(r.dia_semana, 2);
  assert.match(r.aviso ?? "", /sáb → ter/);
});

test("janela em vários dias ou sem janela: mantém o dia", () => {
  const varios = politica({ shippingHoursSettings: { shippingHours: [1, 2].map((d) => ({ dayOfWeek: d, openingTime: "08:00:00", closingTime: "23:59:00" })) } });
  const r = aplicarPolitica({ vtex_id: "x", dia_semana: 3, prazo_dias: 2 }, varios);
  assert.equal(r.dia_semana, undefined);
  assert.equal(r.janela_dia, undefined);
  assert.match(r.aviso ?? "", /2 dias \(seg, ter\)/);
  assert.match(aplicarPolitica({ vtex_id: "x", dia_semana: 3, prazo_dias: 2 }, politica({ shippingHoursSettings: null })).aviso ?? "", /sem janela/);
});

test("inativa na VTEX desliga; ausente não mexe", () => {
  assert.equal(aplicarPolitica({ vtex_id: "x", dia_semana: 6, prazo_dias: 2 }, politica({ isActive: false })).ativa, false);
  const ausente = aplicarPolitica({ vtex_id: "x", dia_semana: 6, prazo_dias: 2 }, undefined);
  assert.deepEqual(Object.keys(ausente), ["aviso"]);
});

test("tempo adicional fora de zero vira aviso", () => {
  const r = aplicarPolitica({ vtex_id: "x", dia_semana: 6, prazo_dias: 2 }, politica({ additionalTime: "1.00:00:00" }));
  assert.match(r.aviso ?? "", /Tempo adicional/);
});
