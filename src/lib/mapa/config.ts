/**
 * Mapa base do Painel de Entregas: PMTiles (Protomaps/OpenStreetMap) recortado
 * por `scripts/mapa/gerar-pmtiles.ps1`, um arquivo por região, até o zoom 14
 * (juntos passariam dos 50 MB por arquivo do Supabase Free).
 * Ver doc do projeto "08-mapa".
 */

/** Regiões com mapa: Grande São Paulo e Rio + Niterói + São Gonçalo. */
export type RegiaoId = "sp" | "rj";

const BUCKET_MAPAS = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/Mantiqueira%20Mapas`;

/**
 * URL pública do .pmtiles de cada região (servidor com Range + CORS).
 * Padrão: bucket "Mantiqueira Mapas" do Supabase do projeto (precisa ser público). Alternativa já testada
 * (Range OK, CORS a confirmar): WordPress da Mantiqueira,
 * https://mantiqueirabrasil.com.br/novo/wp-content/themes/mantiqueira/assets/maps/mantiqueira.pmtiles
 */
export const MAPA_PMTILES_URL: Record<RegiaoId, string> = {
  sp: process.env.NEXT_PUBLIC_MAPA_PMTILES_URL ?? `${BUCKET_MAPAS}/mantiqueira.pmtiles`,
  rj: process.env.NEXT_PUBLIC_MAPA_PMTILES_RJ_URL ?? `${BUCKET_MAPAS}/mantiqueira-rj.pmtiles`,
};

/** Fontes e ícones do tema Protomaps. TODO: servir de /public para não depender do GitHub Pages. */
export const MAPA_ASSETS_URL = "https://protomaps.github.io/basemaps-assets";

/** Worker do MapLibre, copiado para /public no postinstall (scripts/mapa/copiar-worker.mjs). */
export const MAPLIBRE_WORKER_URL = "/maplibre/maplibre-gl-worker.mjs";

type Limites = [[number, number], [number, number]];

export const REGIOES: Record<
  RegiaoId,
  {
    nome: string;
    centro: [number, number];
    zoom: number;
    /** até onde o mapa rola: a área do arquivo (scripts/mapa/regiao-*.geojson), com folga */
    limites: Limites;
    /** mancha urbana: enquadramento da visão do estado */
    limitesEstado: Limites;
    /**
     * Regiões de CEP-5 (CNEFE 2022 + CEPs de entrega da VTEX), geradas por
     * scripts/mapa/regioes-cep/gerar_regioes.py. Estático, servido pelo Next.
     */
    regioesCepUrl: string;
  }
> = {
  sp: {
    nome: "Grande São Paulo",
    centro: [-46.633, -23.55],
    zoom: 10,
    limites: [
      [-47.75, -24.45],
      [-45.15, -22.8],
    ],
    limitesEstado: [
      [-46.92, -23.78],
      [-46.3, -23.38],
    ],
    regioesCepUrl: "/mapas/cep5-rmsp.geojson",
  },
  rj: {
    nome: "Rio, Niterói e São Gonçalo",
    centro: [-43.32, -22.91],
    zoom: 10,
    limites: [
      [-44.35, -23.45],
      [-42.35, -22.35],
    ],
    limitesEstado: [
      [-43.75, -23.08],
      [-42.89, -22.75],
    ],
    regioesCepUrl: "/mapas/cep5-rj.geojson",
  },
};
