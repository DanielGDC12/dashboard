import "server-only";
import cepsRj from "./dados/ceps-rj.json";
import cepsSp from "./dados/ceps-rmsp.json";
import faixas from "./dados/faixas-vtex.json";
import { formatCep } from "@/lib/territorio/status";
import type { RegiaoId } from "./config";
import type { LngLat, Limites } from "./regioes";

/*
 * CEPs da Grande SP e do Rio, Niterói e São Gonçalo (pontos médios do CNEFE 2022) e faixas de CEP com entrega
 * na VTEX (tabelas de frete exportadas), gerados por
 * scripts/mapa/regioes-cep/gerar_regioes.py. Só no servidor (~4 MB).
 */

/** m: município · b: limites do CEP-5 · p: ponto médio por CEP-8 · x: CEP-8 sem ponto confiável */
type Cep5 = { m?: string; b?: [number, number, number, number]; p: Record<string, LngLat>; x?: string[] };

const CEPS_POR_REGIAO: Record<RegiaoId, Record<string, Cep5>> = {
  sp: cepsSp as unknown as Record<string, Cep5>,
  rj: cepsRj as unknown as Record<string, Cep5>,
};
const FAIXAS = Object.entries(faixas as unknown as Record<string, Record<string, [number, number][]>>).flatMap(([uf, tabelas]) =>
  Object.entries(tabelas).map(([tabela, lista]) => ({
    uf,
    tabela,
    inicios: lista.map((f) => f[0]),
    fins: lista.map((f) => f[1]),
  })),
);

/** Região do mapa que tem o CEP-5 (null = fora das duas). */
function regiaoDoCep5(c5: string): RegiaoId | null {
  return c5 in CEPS_POR_REGIAO.sp ? "sp" : c5 in CEPS_POR_REGIAO.rj ? "rj" : null;
}

function dadosDoCep5(c5: string): Cep5 | undefined {
  const r = regiaoDoCep5(c5);
  return r ? CEPS_POR_REGIAO[r][c5] : undefined;
}

/**
 * Tabelas que valem para o CEP: só as da UF dele (SP 0–1, RJ 20–28). A tabela
 * de sexta de SP tem um CEP do Rio (22793-081), que não conta para o painel.
 */
function faixasDaUf(n: number) {
  const prefixo = Math.floor(n / 1_000_000);
  const uf = prefixo < 20 ? "SP" : prefixo <= 28 ? "RJ" : null;
  return FAIXAS.filter((f) => f.uf === uf);
}

/** Último índice com inicio <= x (busca binária). */
function ate(inicios: number[], x: number) {
  let lo = 0;
  let hi = inicios.length - 1;
  let r = -1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (inicios[m] <= x) {
      r = m;
      lo = m + 1;
    } else hi = m - 1;
  }
  return r;
}

/** Tabelas de frete da VTEX cujas faixas contêm o CEP (vazio = sem entrega). */
export function tabelasDoCep(cep: string): string[] {
  const n = Number(cep.replace(/\D/g, ""));
  if (!Number.isFinite(n)) return [];
  return faixasDaUf(n).filter((f) => {
    const i = ate(f.inicios, n);
    return i >= 0 && n <= f.fins[i];
  }).map((f) => f.tabela);
}

/**
 * Faixa de CEP das tabelas de frete da VTEX que contém o CEP (a mais estreita,
 * se houver mais de uma). É a "região" de uma assinatura cujo CEP não bate com
 * nenhuma rua do cadastro.
 */
export function faixaDoCep(cep: string): { inicio: string; fim: string } | null {
  const n = Number(cep.replace(/\D/g, ""));
  if (!Number.isFinite(n)) return null;
  let melhor: [number, number] | null = null;
  for (const f of faixasDaUf(n)) {
    const i = ate(f.inicios, n);
    if (i < 0 || n > f.fins[i]) continue;
    if (!melhor || f.fins[i] - f.inicios[i] < melhor[1] - melhor[0]) melhor = [f.inicios[i], f.fins[i]];
  }
  if (!melhor) return null;
  const cep8 = (x: number) => formatCep(String(x).padStart(8, "0"));
  return { inicio: cep8(melhor[0]), fim: cep8(melhor[1]) };
}

/** Município do CEP-5 no CNEFE (null fora das regiões do mapa). */
export function municipioDoCep(cep: string): string | null {
  return dadosDoCep5(cep.replace(/\D/g, "").slice(0, 5))?.m ?? null;
}

export function temEntregaVtex(cep: string) {
  return tabelasDoCep(cep).length > 0;
}

/** Ponto médio dos endereços do CEP-8 (CNEFE); null se o CEP não aparece no CNEFE das regiões do mapa. */
export function pontoDoCep(cep: string): LngLat | null {
  const d = cep.replace(/\D/g, "");
  return dadosDoCep5(d.slice(0, 5))?.p[d.slice(5)] ?? null;
}

export type ConsultaCep = {
  cep: string;
  formatado: string;
  /** região do mapa em que o CEP está (null = fora das duas) */
  regiao: RegiaoId | null;
  /** o CEP-8 existe no CNEFE */
  conhecido: boolean;
  municipio: string | null;
  cep5: string;
  ponto: LngLat | null;
  /** enquadramento: a região do CEP-5 (ou em volta do ponto) */
  limites: Limites | null;
  vtex: { temEntrega: boolean; tabelas: string[] };
};

export function consultarCep(cep: string): ConsultaCep | null {
  const d = cep.replace(/\D/g, "");
  if (d.length !== 8) return null;
  const c5 = dadosDoCep5(d.slice(0, 5));
  const ponto = c5?.p[d.slice(5)] ?? null;
  const tabelas = tabelasDoCep(d);
  const limites: Limites | null = c5?.b
    ? [
        [c5.b[0], c5.b[1]],
        [c5.b[2], c5.b[3]],
      ]
    : ponto
      ? [
          [ponto[0] - 0.006, ponto[1] - 0.006],
          [ponto[0] + 0.006, ponto[1] + 0.006],
        ]
      : null;
  return {
    cep: d,
    formatado: formatCep(d),
    regiao: regiaoDoCep5(d.slice(0, 5)),
    conhecido: !!ponto || !!c5?.x?.includes(d.slice(5)),
    municipio: c5?.m ?? null,
    cep5: d.slice(0, 5),
    ponto,
    limites,
    vtex: { temEntrega: tabelas.length > 0, tabelas },
  };
}
