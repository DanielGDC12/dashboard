// node --test src/lib/territorio/frete.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { cortesDaArea, freteDaUf, textoPrazo, textoValor, type PoliticaArea } from "./frete.ts";

// Políticas lidas no admin em 18/12/2026 (janela 08:00–23:59, prazo 2 dias úteis).
const P: PoliticaArea[] = [
  { uf: "SP", dia: 1, valor: 7.9, prazo: 2, janelaDia: 4, janelaFim: "23:59:00" },
  { uf: "SP", dia: 3, valor: 7.9, prazo: 2, janelaDia: 1, janelaFim: "23:59:00" },
  { uf: "RJ", dia: 3, valor: 6.5, prazo: 2, janelaDia: 1, janelaFim: "23:59" },
  { uf: "RJ", dia: 6, valor: 6.5, prazo: 2, janelaDia: 4, janelaFim: "23:59" },
];

test("corte = fim da janela de envio de cada dia", () => {
  assert.deepEqual(
    cortesDaArea(P, "SP", [3, 1]).map((c) => c.texto),
    ["pedido até qui 23:59 → entrega seg", "pedido até seg 23:59 → entrega qua"],
  );
  assert.equal(cortesDaArea(P, "RJ", [6])[0].texto, "pedido até qui 23:59 → entrega sáb");
  assert.equal(cortesDaArea(P, "SP", [5])[0].texto, "sex: sem política de envio ativa");
});

test("frete e prazo por UF", () => {
  const sp = freteDaUf(P, "SP");
  assert.deepEqual(sp.valores, [7.9]);
  assert.deepEqual(sp.dias, [1, 3]);
  assert.equal(textoValor(sp.valores)?.replace(/\s/g, " "), "R$ 7,90");
  assert.equal(textoValor([6.5, 7.9])?.replace(/\s/g, " "), "R$ 6,50 a R$ 7,90");
  assert.equal(textoPrazo([2]), "2 dias úteis");
  assert.equal(textoPrazo([1]), "1 dia útil");
  assert.equal(textoValor([]), null);
});
