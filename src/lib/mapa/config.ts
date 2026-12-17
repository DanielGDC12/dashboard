/**
 * Mapa base do Painel de Entregas: PMTiles (Protomaps/OpenStreetMap) recortado
 * por `scripts/mapa/gerar-pmtiles.ps1`. Hoje: só Grande SP, até o zoom 14
 * (visual provisório; região, zoom e hospedagem definitivos a decidir).
 * Ver doc do projeto "08-mapa".
 */

/**
 * URL pública do .pmtiles (servidor com Range + CORS).
 * Padrão: bucket público "Maps" do Supabase do projeto. Alternativa já testada
 * (Range OK, CORS a confirmar): WordPress da Mantiqueira,
 * https://mantiqueirabrasil.com.br/novo/wp-content/themes/mantiqueira/assets/maps/mantiqueira.pmtiles
 */
export const MAPA_PMTILES_URL =
  process.env.NEXT_PUBLIC_MAPA_PMTILES_URL ??
  `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/Maps/mantiqueira.pmtiles`;

/** Fontes e ícones do tema Protomaps. TODO: servir de /public para não depender do GitHub Pages. */
export const MAPA_ASSETS_URL = "https://protomaps.github.io/basemaps-assets";

/** Worker do MapLibre, copiado para /public no postinstall (scripts/mapa/copiar-worker.mjs). */
export const MAPLIBRE_WORKER_URL = "/maplibre/maplibre-gl-worker.mjs";

/** Área coberta pelo arquivo (scripts/mapa/regiao-grande-sp.geojson), com folga. */
export const MAPA_LIMITES: [[number, number], [number, number]] = [
  [-47.75, -24.45],
  [-45.15, -22.8],
];

/** Regiões presentes no arquivo atual. Para voltar o Rio: regiao-sp-rj + `rj` aqui. */
export type RegiaoId = "sp";

export const REGIOES: Record<RegiaoId, { nome: string; centro: [number, number]; zoom: number }> = {
  sp: { nome: "Grande São Paulo", centro: [-46.633, -23.55], zoom: 10 },
};

/**
 * Regiões de CEP-5 da RMSP (CNEFE 2022 + CEPs de entrega da VTEX), geradas por
 * scripts/mapa/regioes-cep/gerar_regioes.py. Estático, servido pelo Next.
 */
export const REGIOES_CEP_URL = "/mapas/cep5-rmsp.geojson";

/** Mancha urbana da Grande São Paulo — enquadramento da visão do estado. */
export const LIMITES_RMSP: [[number, number], [number, number]] = [
  [-46.92, -23.78],
  [-46.3, -23.38],
];
