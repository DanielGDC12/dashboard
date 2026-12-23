// node --test src/lib/feriados/feriados.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { lerFeriados, nacionaisForaDaVtex } from "./feriados.ts";

test("lê data simples, com hora e período; item inválido só conta", () => {
  const r = lerFeriados([
    { id: "2", name: "Carnaval", startDate: "2027-02-08", endDate: "2027-02-09" },
    { id: "1", name: "Natal", startDate: "2026-12-25T00:00:00" },
    { id: "3", name: "Sem data" },
    { id: "4", startDate: "2027-01-01", endDate: null },
  ]);
  assert.deepEqual([...r.feriados], [
    ["2026-12-25", "Natal"],
    ["2027-01-01", "Feriado"],
    ["2027-02-08", "Carnaval"],
    ["2027-02-09", "Carnaval"],
  ]);
  assert.equal(r.invalidos, 1);
});

test("feriado nacional que falta na VTEX, inclusive na virada do ano", () => {
  const vtex = new Map([["2026-12-25", "Natal"]]);
  assert.deepEqual(nacionaisForaDaVtex(vtex, "2026-12-23", "2027-01-05"), [{ data: "2027-01-01", nome: "Confraternização Universal" }]);
  assert.deepEqual(nacionaisForaDaVtex(new Map(), "2027-03-20", "2027-03-31"), [{ data: "2027-03-26", nome: "Sexta-feira Santa" }]);
});
