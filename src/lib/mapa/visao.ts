import "server-only";
import type { BairroNode, CidadeNode, EstadoNode } from "@/lib/territorio/data";
import type { AreaStatus } from "@/lib/territorio/status";
import type { RotuloMapa, RuaMapa } from "@/components/territorio/mapa-territorio";
import { pontoDoCep, temEntregaVtex } from "./ceps";
import { LIMITES_RMSP } from "./config";
import { centroBairro, estadoNoMapa, limitesEm, municipioRmsp, statusPorCep5, type Limites } from "./rmsp";

/*
 * Monta as props do MapaTerritorio para cada nível do Território.
 * Devolve null quando a área está fora da base do mapa (hoje: só Grande SP);
 * nesse caso a página usa o mapa ilustrativo.
 */

export type VisaoMapa = {
  limites: Limites;
  statusCep5: Record<string, [number, number]>;
  rotulos: RotuloMapa[];
  semPosicao: number;
  nivel: string;
  /** ruas no mapa (nível Bairro: todas; acima: só as que divergem da VTEX) */
  ruas: RuaMapa[];
  /** Painel × VTEX nesta visão */
  divergencias: { liberadasSemVtex: number; fechadasComVtex: number; semPosicao: number };
};

/**
 * Ruas da visão cruzadas com a VTEX. Divergência = liberada no painel e fora das
 * tabelas de frete da VTEX, ou fechada no painel e com entrega na VTEX.
 */
function ruasMapa(bairros: BairroNode[], todas: boolean, hrefRua: (b: BairroNode, id: number) => string) {
  const ruas: RuaMapa[] = [];
  const div = { liberadasSemVtex: 0, fechadasComVtex: 0, semPosicao: 0 };
  for (const b of bairros) {
    for (const r of b.ruas) {
      const vtex = temEntregaVtex(r.cep);
      const divergente = r.liberada !== vtex;
      if (divergente) {
        if (r.liberada) div.liberadasSemVtex++;
        else div.fechadasComVtex++;
      }
      if (!todas && !divergente) continue;
      const ponto = pontoDoCep(r.cep);
      if (!ponto) {
        if (divergente) div.semPosicao++;
        continue;
      }
      ruas.push({ id: r.id, nome: r.logradouro, cep: r.cep, liberada: r.liberada, vtex, divergente, ponto, href: hrefRua(b, r.id) });
    }
  }
  return { ruas, divergencias: div };
}

function valor(status: AreaStatus, pct: number) {
  return status === "fechado" ? "fechado" : `${pct}%`;
}

/** Enquadra os pontos (com folga); com menos de 2 pontos usa o padrão. */
function limitesDosPontos(pontos: [number, number][], padrao: Limites, folga = 0.02): Limites {
  if (pontos.length < 2) return padrao;
  const xs = pontos.map((p) => p[0]);
  const ys = pontos.map((p) => p[1]);
  return [
    [Math.min(...xs) - folga, Math.min(...ys) - folga],
    [Math.max(...xs) + folga, Math.max(...ys) + folga],
  ];
}

function ruasDe(bairros: BairroNode[]) {
  return bairros.flatMap((b) => b.ruas);
}

export function visaoEstado(estado: EstadoNode): VisaoMapa | null {
  if (!estadoNoMapa(estado.sigla)) return null;
  const rotulos: RotuloMapa[] = [];
  let semPosicao = 0;
  for (const c of estado.cidades) {
    const m = municipioRmsp(c.slug, c.ibge);
    if (!m) {
      semPosicao++;
      continue;
    }
    rotulos.push({ chave: c.slug, nome: c.nome, status: c.status, valor: valor(c.status, c.pct), href: c.href, posicao: m.centro });
  }
  return {
    limites: LIMITES_RMSP,
    statusCep5: statusPorCep5(estado.cidades.flatMap((c) => ruasDe(c.bairros))),
    rotulos,
    semPosicao,
    nivel: "cidades",
    ...ruasMapa(
      estado.cidades.flatMap((c) => c.bairros),
      false,
      (b, id) => `${b.href}#rua-${id}`,
    ),
  };
}

export function visaoCidade(cidade: CidadeNode): VisaoMapa | null {
  const m = municipioRmsp(cidade.slug, cidade.ibge);
  if (!m || !estadoNoMapa(cidade.uf)) return null;
  const rotulos: RotuloMapa[] = [];
  let semPosicao = 0;
  for (const b of cidade.bairros) {
    const p = centroBairro(m.nome, b.nome);
    if (!p) {
      semPosicao++;
      continue;
    }
    rotulos.push({ chave: b.slug, nome: b.nome, status: b.status, valor: valor(b.status, b.pct), href: b.href, posicao: p });
  }
  return {
    // enquadra os bairros cadastrados; sem bairros com posição, o município inteiro
    limites: limitesDosPontos(rotulos.map((r) => r.posicao), m.limites),
    statusCep5: statusPorCep5(ruasDe(cidade.bairros)),
    rotulos,
    semPosicao,
    nivel: "bairros",
    ...ruasMapa(cidade.bairros, false, (b, id) => `${b.href}#rua-${id}`),
  };
}

export function visaoBairro(cidade: CidadeNode, bairro: BairroNode): VisaoMapa | null {
  const m = municipioRmsp(cidade.slug, cidade.ibge);
  if (!m || !estadoNoMapa(cidade.uf)) return null;
  const p = centroBairro(m.nome, bairro.nome);
  const cruzamento = ruasMapa([bairro], true, (_b, id) => `#rua-${id}`);
  const pontos = cruzamento.ruas.map((r) => r.ponto);
  const padrao = p ? limitesEm(p, 0.018) : m.limites;
  return {
    // enquadra as ruas do bairro; sem posição, ~2 km em volta do centro do bairro
    limites: limitesDosPontos(pontos, padrao, 0.006),
    statusCep5: statusPorCep5(bairro.ruas),
    rotulos: p
      ? [{ chave: bairro.slug, nome: bairro.nome, status: bairro.status, valor: valor(bairro.status, bairro.pct), href: bairro.href, posicao: p }]
      : [],
    semPosicao: p ? 0 : 1,
    nivel: "bairro",
    ...cruzamento,
  };
}
