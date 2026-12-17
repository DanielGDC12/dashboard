import "server-only";
import ceps from "./dados/ceps-rmsp.json";
import faixas from "./dados/faixas-vtex.json";
import { formatCep } from "@/lib/territorio/status";
import type { LngLat, Limites } from "./rmsp";

/*
 * CEPs da Grande SP (pontos médios do CNEFE 2022) e faixas de CEP com entrega
 * na VTEX (tabelas de frete exportadas), gerados por
 * scripts/mapa/regioes-cep/gerar_regioes.py. Só no servidor (~3 MB).
 */

/** m: município · b: limites do CEP-5 · p: ponto médio por CEP-8 · x: CEP-8 sem ponto confiável */
type Cep5 = { m?: string; b?: [number, number, number, number]; p: Record<string, LngLat>; x?: string[] };

const CEPS = ceps as unknown as Record<string, Cep5>;
const FAIXAS = Object.entries(faixas as unknown as Record<string, [number, number][]>).map(([tabela, lista]) => ({
  tabela,
  inicios: lista.map((f) => f[0]),
  fins: lista.map((f) => f[1]),
}));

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
  return FAIXAS.filter((f) => {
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
  for (const f of FAIXAS) {
    const i = ate(f.inicios, n);
    if (i < 0 || n > f.fins[i]) continue;
    if (!melhor || f.fins[i] - f.inicios[i] < melhor[1] - melhor[0]) melhor = [f.inicios[i], f.fins[i]];
  }
  if (!melhor) return null;
  const cep8 = (x: number) => formatCep(String(x).padStart(8, "0"));
  return { inicio: cep8(melhor[0]), fim: cep8(melhor[1]) };
}

/** Município do CEP-5 no CNEFE da Grande SP (null fora da RMSP). */
export function municipioDoCep(cep: string): string | null {
  return CEPS[cep.replace(/\D/g, "").slice(0, 5)]?.m ?? null;
}

export function temEntregaVtex(cep: string) {
  return tabelasDoCep(cep).length > 0;
}

/** Ponto médio dos endereços do CEP-8 (CNEFE); null se o CEP não aparece no CNEFE da RMSP. */
export function pontoDoCep(cep: string): LngLat | null {
  const d = cep.replace(/\D/g, "");
  return CEPS[d.slice(0, 5)]?.p[d.slice(5)] ?? null;
}

export type ConsultaCep = {
  cep: string;
  formatado: string;
  /** o CEP-8 existe no CNEFE (Grande SP) */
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
  const c5 = CEPS[d.slice(0, 5)];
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
    conhecido: !!ponto || !!c5?.x?.includes(d.slice(5)),
    municipio: c5?.m ?? null,
    cep5: d.slice(0, 5),
    ponto,
    limites,
    vtex: { temEntrega: tabelas.length > 0, tabelas },
  };
}
