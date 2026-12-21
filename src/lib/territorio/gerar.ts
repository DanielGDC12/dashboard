/*
 * Território real (Fase 2): CNEFE 2022 (IBGE) + tabelas de frete da VTEX → cadastro
 * do DER (estado › cidade › bairro › rua) e regras de dias. Puro (sem I/O), para
 * o script de carga (scripts/territorio/carregar-territorio.ts) e para
 * `node --test src/lib/territorio/gerar.test.ts`.
 *
 * Unidade de área = CEP-8. Cada CEP vira UMA rua:
 *  - logradouro = o nome com mais endereços no CEP (o CNEFE pode ter vários: CEP
 *    geral de comunidade, grafias diferentes); `logradouros` guarda quantos são;
 *  - bairro = a localidade do IBGE com mais endereços no CEP.
 * Assim cada CEP aponta para uma rua só e a assinatura sempre acha a sua rua.
 *
 * Dias de um CEP = dias das políticas ativas da UF do município do CEP cujas
 * faixas o contêm (um CEP do RJ numa tabela de SP não ganha o dia de SP).
 *
 * Regras (precedência Rua > Bairro > Cidade, como na vw_regra_efetiva_rua):
 *  - Cidade: ATIVO se tem algum CEP com entrega; dias = combinação mais comum
 *    entre as suas ruas com entrega.
 *  - Bairro: ATIVO se tem algum CEP com entrega; regra própria só quando a
 *    combinação mais comum do bairro difere da cidade (senão herda).
 *  - Rua: ATIVO se o CEP tem entrega; regra própria (segue_regra_bairro = false)
 *    só quando os dias do CEP diferem dos do bairro. Sem entrega = INATIVO.
 *  - Estado: ATIVO se tem alguma cidade ativa.
 * Empate na combinação mais comum: mais endereços, depois a menor chave.
 */

export type LinhaCnefe = {
  cep: string;
  uf: string;
  cod_municipio: string;
  municipio: string;
  bairro: string;
  logradouro: string;
  enderecos: number;
  latitude: number | null;
  longitude: number | null;
};

/** Faixa de CEP-8 (inclusiva) de uma política ativa. */
export type FaixaPolitica = { uf: string; dia: number; inicio: number; fim: number };

export type Status = "ATIVO" | "INATIVO";

export type EstadoGerado = { id: number; sigla: string; nome: string; status: Status };
export type CidadeGerada = { id: number; estado_id: number; nome: string; codigo_ibge: string; status: Status };
export type BairroGerado = { id: number; cidade_id: number; nome: string; status: Status };
export type RuaGerada = {
  id: number;
  bairro_id: number;
  logradouro: string;
  cep: string;
  status: Status;
  segue_regra_bairro: boolean;
  enderecos: number;
  logradouros: number;
  latitude: number | null;
  longitude: number | null;
};
export type RegraGerada = {
  id: number;
  nivel: "CIDADE" | "BAIRRO" | "RUA";
  cidade_id: number | null;
  bairro_id: number | null;
  rua_id: number | null;
  dias: number[];
};

export type TerritorioGerado = {
  estados: EstadoGerado[];
  cidades: CidadeGerada[];
  bairros: BairroGerado[];
  ruas: RuaGerada[];
  regras: RegraGerada[];
  resumo: ResumoGeracao;
};

export type ResumoGeracao = {
  linhasCnefe: number;
  ceps: number;
  cepsComEntrega: number;
  cepsMaisDeUmLogradouro: number;
  porUf: Record<string, { cidades: number; cidadesAtivas: number; bairros: number; bairrosAtivos: number; ruas: number; ruasAtivas: number }>;
  regras: { CIDADE: number; BAIRRO: number; RUA: number };
  /** slugs de bairro repetidos numa cidade (a URL acharia só o primeiro) */
  slugsRepetidos: string[];
};

export const NOME_UF: Record<string, string> = { SP: "São Paulo", RJ: "Rio de Janeiro" };

// ---------------------------------------------------------------------------
// Nomes: o CNEFE vem em maiúsculas e sem acento ("RUA DO REZENDE").
// ---------------------------------------------------------------------------
const MINUSCULAS = new Set(["de", "da", "do", "das", "dos", "e", "em", "na", "no", "nas", "nos", "di", "del", "du", "la", "von", "van"]);
const ROMANO = /^[IVX]+$/;

function capitaliza(parte: string) {
  return parte.charAt(0).toUpperCase() + parte.slice(1);
}

/** "RUA DO REZENDE" → "Rua do Rezende"; "TRAVESSA D'AVILA" → "Travessa D'Avila"; "PRACA XV" → "Praca XV". */
export function nomeProprio(texto: string): string {
  const palavras = texto.trim().split(/\s+/).filter(Boolean);
  return palavras
    .map((p, i) => {
      if (ROMANO.test(p) && p.length <= 5) return p;
      const min = p.toLowerCase();
      if (i > 0 && i < palavras.length - 1 && MINUSCULAS.has(min)) return min;
      return min
        .split("-")
        .map((h) => h.split("'").map(capitaliza).join("'"))
        .join("-");
    })
    .join(" ");
}

export function slugify(nome: string) {
  return nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// ---------------------------------------------------------------------------
// CEP → dias (varredura: CEPs e faixas ordenados)
// ---------------------------------------------------------------------------
export function diasPorCep(ceps: { cep: string; uf: string }[], faixas: FaixaPolitica[]): Map<string, number[]> {
  const out = new Map<string, number[]>();
  const porUf = new Map<string, FaixaPolitica[]>();
  for (const f of faixas) {
    const l = porUf.get(f.uf);
    if (l) l.push(f);
    else porUf.set(f.uf, [f]);
  }
  const cepsPorUf = new Map<string, number[]>();
  for (const c of ceps) {
    const l = cepsPorUf.get(c.uf);
    if (l) l.push(Number(c.cep));
    else cepsPorUf.set(c.uf, [Number(c.cep)]);
  }
  for (const [uf, lista] of cepsPorUf) {
    const fx = (porUf.get(uf) ?? []).slice().sort((a, b) => a.inicio - b.inicio);
    const nums = [...new Set(lista)].sort((a, b) => a - b);
    let k = 0;
    let ativas: FaixaPolitica[] = [];
    for (const n of nums) {
      while (k < fx.length && fx[k].inicio <= n) ativas.push(fx[k++]);
      ativas = ativas.filter((f) => f.fim >= n);
      const dias = [...new Set(ativas.map((f) => f.dia))].sort((a, b) => a - b);
      out.set(String(n).padStart(8, "0"), dias);
    }
  }
  return out;
}

const chaveDias = (d: number[]) => d.join(",");
const diasDaChave = (k: string) => (k ? k.split(",").map(Number) : []);

/** Combinação mais comum (por número de ruas; empate: mais endereços, depois a menor chave). */
function maisComum(ruas: { dias: number[]; enderecos: number }[]): number[] | null {
  const cont = new Map<string, [number, number]>();
  for (const r of ruas) {
    if (!r.dias.length) continue;
    const k = chaveDias(r.dias);
    const c = cont.get(k) ?? [0, 0];
    c[0] += 1;
    c[1] += r.enderecos;
    cont.set(k, c);
  }
  let melhor: string | null = null;
  let mc: [number, number] = [0, 0];
  for (const [k, c] of cont) {
    if (melhor === null || c[0] > mc[0] || (c[0] === mc[0] && (c[1] > mc[1] || (c[1] === mc[1] && k < melhor)))) {
      melhor = k;
      mc = c;
    }
  }
  return melhor === null ? null : diasDaChave(melhor);
}

// ---------------------------------------------------------------------------
// Geração
// ---------------------------------------------------------------------------
type CepAgregado = {
  cep: string;
  uf: string;
  cod: string;
  municipio: string;
  bairro: string;
  logradouro: string;
  logradouros: number;
  enderecos: number;
  latitude: number | null;
  longitude: number | null;
};

/** Junta as linhas do CNEFE (CEP × bairro × logradouro) num registro por CEP. */
export function agregarPorCep(linhas: LinhaCnefe[]): CepAgregado[] {
  type Acc = {
    l: LinhaCnefe;
    porBairro: Map<string, number>;
    porLogradouro: Map<string, number>;
    total: number;
    pesoCoord: number;
    lat: number;
    lon: number;
  };
  const acc = new Map<string, Acc>();
  for (const l of linhas) {
    let a = acc.get(l.cep);
    if (!a) {
      a = { l, porBairro: new Map(), porLogradouro: new Map(), total: 0, pesoCoord: 0, lat: 0, lon: 0 };
      acc.set(l.cep, a);
    }
    a.total += l.enderecos;
    a.porBairro.set(l.bairro, (a.porBairro.get(l.bairro) ?? 0) + l.enderecos);
    a.porLogradouro.set(l.logradouro, (a.porLogradouro.get(l.logradouro) ?? 0) + l.enderecos);
    if (l.latitude != null && l.longitude != null) {
      a.pesoCoord += l.enderecos;
      a.lat += l.latitude * l.enderecos;
      a.lon += l.longitude * l.enderecos;
    }
  }
  const maior = (m: Map<string, number>) => [...m].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0][0];
  return [...acc.values()].map((a) => ({
    cep: a.l.cep,
    uf: a.l.uf,
    cod: a.l.cod_municipio,
    municipio: a.l.municipio,
    bairro: maior(a.porBairro),
    logradouro: maior(a.porLogradouro),
    logradouros: a.porLogradouro.size,
    enderecos: a.total,
    latitude: a.pesoCoord ? Math.round((a.lat / a.pesoCoord) * 1e6) / 1e6 : null,
    longitude: a.pesoCoord ? Math.round((a.lon / a.pesoCoord) * 1e6) / 1e6 : null,
  }));
}

export function gerarTerritorio(linhas: LinhaCnefe[], faixas: FaixaPolitica[]): TerritorioGerado {
  const ceps = agregarPorCep(linhas).sort((a, b) => a.uf.localeCompare(b.uf) || a.municipio.localeCompare(b.municipio, "pt-BR") || a.cep.localeCompare(b.cep));
  const dias = diasPorCep(ceps, faixas);

  const estados: EstadoGerado[] = [];
  const cidades: CidadeGerada[] = [];
  const bairros: BairroGerado[] = [];
  const ruas: RuaGerada[] = [];
  const regras: RegraGerada[] = [];
  const resumo: ResumoGeracao = {
    linhasCnefe: linhas.length,
    ceps: ceps.length,
    cepsComEntrega: 0,
    cepsMaisDeUmLogradouro: ceps.filter((c) => c.logradouros > 1).length,
    porUf: {},
    regras: { CIDADE: 0, BAIRRO: 0, RUA: 0 },
    slugsRepetidos: [],
  };
  const novaRegra = (r: Omit<RegraGerada, "id">) => {
    regras.push({ id: regras.length + 1, ...r });
    resumo.regras[r.nivel] += 1;
  };

  // uf → cod → bairro → ceps
  const arvore = new Map<string, Map<string, { nome: string; bairros: Map<string, CepAgregado[]> }>>();
  for (const c of ceps) {
    let e = arvore.get(c.uf);
    if (!e) arvore.set(c.uf, (e = new Map()));
    let m = e.get(c.cod);
    if (!m) e.set(c.cod, (m = { nome: c.municipio, bairros: new Map() }));
    const b = m.bairros.get(c.bairro);
    if (b) b.push(c);
    else m.bairros.set(c.bairro, [c]);
  }

  for (const uf of [...arvore.keys()].sort()) {
    const estado: EstadoGerado = { id: estados.length + 1, sigla: uf, nome: NOME_UF[uf] ?? uf, status: "INATIVO" };
    estados.push(estado);
    const r = (resumo.porUf[uf] = { cidades: 0, cidadesAtivas: 0, bairros: 0, bairrosAtivos: 0, ruas: 0, ruasAtivas: 0 });
    const municipios = [...arvore.get(uf)!].sort((a, b) => a[1].nome.localeCompare(b[1].nome, "pt-BR"));
    for (const [cod, m] of municipios) {
      const todas = [...m.bairros.values()].flat().map((c) => ({ dias: dias.get(c.cep) ?? [], enderecos: c.enderecos }));
      const diasCidade = maisComum(todas);
      const cidade: CidadeGerada = { id: cidades.length + 1, estado_id: estado.id, nome: m.nome, codigo_ibge: cod, status: diasCidade ? "ATIVO" : "INATIVO" };
      cidades.push(cidade);
      r.cidades += 1;
      if (diasCidade) {
        r.cidadesAtivas += 1;
        estado.status = "ATIVO";
        novaRegra({ nivel: "CIDADE", cidade_id: cidade.id, bairro_id: null, rua_id: null, dias: diasCidade });
      }

      const slugs = new Set<string>();
      const nomesBairro = [...m.bairros.keys()].map((n) => [n, nomeProprio(n) || "Sem bairro"] as const).sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
      for (const [chave, nome] of nomesBairro) {
        const lista = m.bairros.get(chave)!;
        const comDias = lista.map((c) => ({ c, dias: dias.get(c.cep) ?? [], enderecos: c.enderecos }));
        const comum = maisComum(comDias);
        const bairro: BairroGerado = { id: bairros.length + 1, cidade_id: cidade.id, nome, status: comum ? "ATIVO" : "INATIVO" };
        bairros.push(bairro);
        r.bairros += 1;
        const s = slugify(nome);
        if (slugs.has(s)) resumo.slugsRepetidos.push(`${uf}/${slugify(m.nome)}/${s}`);
        slugs.add(s);
        // dias que o bairro passa às ruas: os seus, ou os da cidade (herança)
        let diasBairro = diasCidade ?? [];
        if (comum) {
          r.bairrosAtivos += 1;
          if (chaveDias(comum) !== chaveDias(diasCidade ?? [])) {
            novaRegra({ nivel: "BAIRRO", cidade_id: null, bairro_id: bairro.id, rua_id: null, dias: comum });
          }
          diasBairro = comum;
        }
        for (const { c, dias: d } of comDias.sort((x, y) => x.c.logradouro.localeCompare(y.c.logradouro) || x.c.cep.localeCompare(y.c.cep))) {
          const ativa = d.length > 0;
          const propria = ativa && chaveDias(d) !== chaveDias(diasBairro);
          const rua: RuaGerada = {
            id: ruas.length + 1,
            bairro_id: bairro.id,
            logradouro: nomeProprio(c.logradouro) || "Sem nome",
            cep: c.cep,
            status: ativa ? "ATIVO" : "INATIVO",
            segue_regra_bairro: !propria,
            enderecos: c.enderecos,
            logradouros: c.logradouros,
            latitude: c.latitude,
            longitude: c.longitude,
          };
          ruas.push(rua);
          r.ruas += 1;
          if (ativa) {
            r.ruasAtivas += 1;
            resumo.cepsComEntrega += 1;
          }
          if (propria) novaRegra({ nivel: "RUA", cidade_id: null, bairro_id: null, rua_id: rua.id, dias: d });
        }
      }
    }
  }
  return { estados, cidades, bairros, ruas, regras, resumo };
}

/** Dias efetivos de uma rua gerada (Rua > Bairro > Cidade), para conferência. */
export function diasEfetivos(t: TerritorioGerado, ruaId: number): number[] {
  const rua = t.ruas[ruaId - 1];
  const bairro = t.bairros[rua.bairro_id - 1];
  const daRua = !rua.segue_regra_bairro ? t.regras.find((r) => r.nivel === "RUA" && r.rua_id === rua.id) : undefined;
  if (daRua) return daRua.dias;
  const doBairro = t.regras.find((r) => r.nivel === "BAIRRO" && r.bairro_id === bairro.id);
  if (doBairro) return doBairro.dias;
  return t.regras.find((r) => r.nivel === "CIDADE" && r.cidade_id === bairro.cidade_id)?.dias ?? [];
}

// ---------------------------------------------------------------------------
// Leitura dos CSVs (cnefe2022_<uf>_ruas.csv: cep, uf, cod_municipio, municipio,
// bairro, logradouro, enderecos, latitude, longitude, precisao_coord)
// ---------------------------------------------------------------------------

/** CSV simples (RFC 4180: aspas, vírgulas e quebras dentro de aspas). */
export function lerCsv(texto: string): string[][] {
  const out: string[][] = [];
  let linha: string[] = [];
  let campo = "";
  let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (aspas) {
      if (ch === '"') {
        if (texto[i + 1] === '"') {
          campo += '"';
          i++;
        } else aspas = false;
      } else campo += ch;
    } else if (ch === '"') aspas = true;
    else if (ch === ",") {
      linha.push(campo);
      campo = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && texto[i + 1] === "\n") i++;
      linha.push(campo);
      campo = "";
      if (linha.length > 1 || linha[0] !== "") out.push(linha);
      linha = [];
    } else campo += ch;
  }
  if (campo !== "" || linha.length) {
    linha.push(campo);
    out.push(linha);
  }
  return out;
}

export function lerCnefeCsv(texto: string): LinhaCnefe[] {
  const [cab, ...linhas] = lerCsv(texto.replace(/^\uFEFF/, ""));
  const i = (nome: string) => {
    const k = cab.indexOf(nome);
    if (k < 0) throw new Error(`CSV do CNEFE sem a coluna "${nome}".`);
    return k;
  };
  const [ic, iu, im, inm, ib, il, ie, ila, ilo] = ["cep", "uf", "cod_municipio", "municipio", "bairro", "logradouro", "enderecos", "latitude", "longitude"].map(i);
  const num = (s: string) => (s === "" ? null : Number(s));
  return linhas
    .filter((l) => /^\d{8}$/.test(l[ic] ?? ""))
    .map((l) => ({
      cep: l[ic],
      uf: l[iu].toUpperCase(),
      cod_municipio: l[im],
      municipio: l[inm],
      bairro: l[ib],
      logradouro: l[il],
      enderecos: Number(l[ie]) || 0,
      latitude: num(l[ila]),
      longitude: num(l[ilo]),
    }));
}
