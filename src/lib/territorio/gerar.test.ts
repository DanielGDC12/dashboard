// node --test src/lib/territorio/gerar.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { agregarPorCep, diasEfetivos, diasPorCep, gerarTerritorio, nomeProprio, type FaixaPolitica, type LinhaCnefe } from "./gerar.ts";

const linha = (p: Partial<LinhaCnefe>): LinhaCnefe => ({
  cep: "01000000",
  uf: "SP",
  cod_municipio: "3550308",
  municipio: "São Paulo",
  bairro: "CENTRO",
  logradouro: "RUA A",
  enderecos: 10,
  latitude: -23.5,
  longitude: -46.6,
  ...p,
});

test("nomes do CNEFE ficam com iniciais maiúsculas", () => {
  assert.equal(nomeProprio("RUA DO REZENDE"), "Rua do Rezende");
  assert.equal(nomeProprio("PRACA XV DE NOVEMBRO"), "Praca XV de Novembro");
  assert.equal(nomeProprio("TRAVESSA D'AVILA"), "Travessa D'Avila");
  assert.equal(nomeProprio("VILA SANTA-ROSA"), "Vila Santa-Rosa");
  assert.equal(nomeProprio("DE ALMEIDA"), "De Almeida");
  assert.equal(nomeProprio("RUA E"), "Rua E");
  assert.equal(nomeProprio("RUA A DO LOTEAMENTO"), "Rua A do Loteamento");
});

test("dias do CEP: só faixas da UF do CEP, com sobreposição", () => {
  const faixas: FaixaPolitica[] = [
    { uf: "SP", dia: 1, inicio: 1000000, fim: 1999999 },
    { uf: "SP", dia: 4, inicio: 1500000, fim: 1500010 },
    { uf: "SP", dia: 5, inicio: 22793081, fim: 22793081 },
    { uf: "RJ", dia: 3, inicio: 22793081, fim: 22793081 },
  ];
  const d = diasPorCep(
    [
      { cep: "01500005", uf: "SP" },
      { cep: "01600000", uf: "SP" },
      { cep: "02000000", uf: "SP" },
      { cep: "22793081", uf: "RJ" },
    ],
    faixas,
  );
  assert.deepEqual(d.get("01500005"), [1, 4]);
  assert.deepEqual(d.get("01600000"), [1]);
  assert.deepEqual(d.get("02000000"), []);
  assert.deepEqual(d.get("22793081"), [3]); // não ganha a sexta de SP
});

test("um CEP vira uma rua: logradouro e bairro com mais endereços", () => {
  const [c] = agregarPorCep([
    linha({ logradouro: "RUA X", bairro: "A", enderecos: 5, latitude: -23, longitude: -46 }),
    linha({ logradouro: "RUA Y", bairro: "B", enderecos: 20, latitude: -24, longitude: -47 }),
    linha({ logradouro: "RUA X", bairro: "B", enderecos: 1, latitude: null, longitude: null }),
  ]);
  assert.equal(c.logradouro, "RUA Y");
  assert.equal(c.bairro, "B");
  assert.equal(c.logradouros, 2);
  assert.equal(c.enderecos, 26);
  assert.equal(c.latitude, -23.8);
});

test("regras: cidade = mais comum, bairro só se diferente, rua só se diferente", () => {
  const faixas: FaixaPolitica[] = [
    { uf: "SP", dia: 1, inicio: 1000000, fim: 1000005 }, // A: 1000000..1000005 seg
    { uf: "SP", dia: 4, inicio: 1000005, fim: 1000005 }, // 1000005 seg+qui (exceção)
    { uf: "SP", dia: 2, inicio: 2000000, fim: 2000009 }, // B: ter
  ];
  const linhas = [
    ...["01000000", "01000001", "01000002", "01000005"].map((cep) => linha({ cep, bairro: "BAIRRO A" })),
    linha({ cep: "01000009", bairro: "BAIRRO A" }), // sem entrega
    ...["02000000", "02000001"].map((cep) => linha({ cep, bairro: "BAIRRO B" })),
    linha({ cep: "03000000", bairro: "BAIRRO C" }), // bairro sem entrega
    linha({ cep: "06000000", cod_municipio: "3505708", municipio: "Barueri", bairro: "X" }), // cidade sem entrega
  ];
  const t = gerarTerritorio(linhas, faixas);
  assert.equal(t.estados.length, 1);
  assert.equal(t.estados[0].status, "ATIVO");
  const sp = t.cidades.find((c) => c.nome === "São Paulo")!;
  const barueri = t.cidades.find((c) => c.nome === "Barueri")!;
  assert.equal(sp.status, "ATIVO");
  assert.equal(barueri.status, "INATIVO");
  assert.deepEqual(t.regras.find((r) => r.nivel === "CIDADE" && r.cidade_id === sp.id)?.dias, [1]);
  assert.equal(t.regras.filter((r) => r.nivel === "CIDADE").length, 1);

  const b = (nome: string) => t.bairros.find((x) => x.nome === nome)!;
  assert.equal(b("Bairro A").status, "ATIVO");
  assert.equal(b("Bairro C").status, "INATIVO");
  // A herda da cidade (seg); B tem regra própria (ter)
  assert.equal(t.regras.find((r) => r.nivel === "BAIRRO" && r.bairro_id === b("Bairro A").id), undefined);
  assert.deepEqual(t.regras.find((r) => r.nivel === "BAIRRO" && r.bairro_id === b("Bairro B").id)?.dias, [2]);

  const rua = (cep: string) => t.ruas.find((r) => r.cep === cep)!;
  assert.equal(rua("01000009").status, "INATIVO");
  assert.equal(rua("01000005").segue_regra_bairro, false);
  assert.deepEqual(diasEfetivos(t, rua("01000005").id), [1, 4]);
  assert.deepEqual(diasEfetivos(t, rua("01000000").id), [1]);
  assert.deepEqual(diasEfetivos(t, rua("02000001").id), [2]);
  assert.equal(t.regras.filter((r) => r.nivel === "RUA").length, 1);

  // toda rua ativa tem como dias efetivos os dias do seu CEP
  const d = diasPorCep(t.ruas.map((r) => ({ cep: r.cep, uf: "SP" })), faixas);
  for (const r of t.ruas) if (r.status === "ATIVO") assert.deepEqual(diasEfetivos(t, r.id), d.get(r.cep));
});

test("CSV do CNEFE: aspas e vírgulas no logradouro", async () => {
  const { lerCnefeCsv } = await import("./gerar.ts");
  const csv =
    "cep,uf,cod_municipio,municipio,bairro,logradouro,enderecos,latitude,longitude,precisao_coord\r\n" +
    '20231092,RJ,3304557,Rio de Janeiro,CENTRO,"RUA ""X"", LOTE 2",526,-22.913785,-43.187913,endereco\r\n' +
    "20231093,RJ,3304557,Rio de Janeiro,CENTRO,RUA Y,3,,,\r\n";
  const l = lerCnefeCsv(csv);
  assert.equal(l.length, 2);
  assert.equal(l[0].logradouro, 'RUA "X", LOTE 2');
  assert.equal(l[0].enderecos, 526);
  assert.equal(l[1].latitude, null);
});
