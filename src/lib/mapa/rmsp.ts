import "server-only";
import meta from "./dados/rmsp-meta.json";
import { slugify } from "@/lib/territorio/status";

/*
 * Metadados da Grande São Paulo para o mapa do Território, gerados com as regiões
 * de CEP (scripts/mapa/regioes-cep/gerar_regioes.py): municípios (centro e
 * limites), localidades/bairros do CNEFE e o resumo da cobertura de entrega na VTEX.
 * Lido só no servidor; o client recebe apenas o que a visão usa.
 */

export type LngLat = [number, number];
export type Limites = [LngLat, LngLat];

export type CoberturaVtex = {
  /** códigos das tabelas de frete importadas */
  tabelas: string[];
  enderecos: number;
  cobertos: number;
  cep5Total: number;
  cep5Parcial: number;
};

type Municipio = { ibge: number; nome: string; centro: LngLat; limites: Limites; enderecos: number };

const MUNICIPIOS = meta.municipios as unknown as Record<string, Municipio>;
const LOCALIDADES = meta.localidades as unknown as Record<string, Record<string, [number, number, number]>>;

export const COBERTURA_VTEX = meta.vtex as CoberturaVtex;
export const FONTE_REGIOES = meta.fonte;

/** Município da RMSP pelo slug da cidade do DER (ou pelo código IBGE). */
export function municipioRmsp(slug: string, ibge?: string | number) {
  const m = MUNICIPIOS[slugify(slug)];
  if (m) return m;
  if (ibge) return Object.values(MUNICIPIOS).find((x) => String(x.ibge) === String(ibge)) ?? null;
  return null;
}

/** O mapa MapLibre cobre o estado? Hoje só SP (Grande São Paulo). */
export function estadoNoMapa(sigla: string) {
  return sigla.toUpperCase() === "SP";
}

/** Centro de um bairro pelo nome (localidade do CNEFE, mesma grafia sem acento). */
export function centroBairro(municipioSlug: string, bairroNome: string): LngLat | null {
  const l = LOCALIDADES[slugify(municipioSlug)]?.[slugify(bairroNome)];
  return l ? [l[0], l[1]] : null;
}

/** Limites em volta de um ponto (raio em graus; ~0,01° ≈ 1 km). */
export function limitesEm([lng, lat]: LngLat, raio = 0.012): Limites {
  return [
    [lng - raio, lat - raio],
    [lng + raio, lat + raio],
  ];
}

/** Status por CEP-5 a partir das ruas do DER: [liberadas, total]. */
export function statusPorCep5(ruas: { cep: string; liberada: boolean }[]) {
  const out: Record<string, [number, number]> = {};
  for (const r of ruas) {
    const c5 = r.cep.replace(/\D/g, "").slice(0, 5);
    if (c5.length !== 5) continue;
    const a = (out[c5] ??= [0, 0]);
    if (r.liberada) a[0] += 1;
    a[1] += 1;
  }
  return out;
}
