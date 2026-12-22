import "server-only";
import metaRj from "./dados/rj-meta.json";
import metaSp from "./dados/rmsp-meta.json";
import { slugify } from "@/lib/territorio/status";
import type { RegiaoId } from "./config";

/*
 * Metadados das regiões do mapa do Território (Grande SP; Rio, Niterói e São
 * Gonçalo), gerados com as regiões de CEP (scripts/mapa/regioes-cep/gerar_regioes.py):
 * municípios (centro e limites) e localidades/bairros do CNEFE.
 * Lido só no servidor; o client recebe apenas o que a visão usa.
 */

export type LngLat = [number, number];
export type Limites = [LngLat, LngLat];

type Municipio = { ibge: number; nome: string; centro: LngLat; limites: Limites; enderecos: number };

const MUNICIPIOS = { ...metaSp.municipios, ...metaRj.municipios } as unknown as Record<string, Municipio>;
const LOCALIDADES = { ...metaSp.localidades, ...metaRj.localidades } as unknown as Record<
  string,
  Record<string, [number, number, number]>
>;

/** Município coberto pelo mapa, pelo slug da cidade do DER (ou pelo código IBGE). */
export function municipioNoMapa(slug: string, ibge?: string | number) {
  const m = MUNICIPIOS[slugify(slug)];
  if (m) return m;
  if (ibge) return Object.values(MUNICIPIOS).find((x) => String(x.ibge) === String(ibge)) ?? null;
  return null;
}

/** Região do mapa MapLibre que cobre o estado (null = sem mapa). */
export function regiaoDoEstado(sigla: string): RegiaoId | null {
  const uf = sigla.toUpperCase();
  return uf === "SP" ? "sp" : uf === "RJ" ? "rj" : null;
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
