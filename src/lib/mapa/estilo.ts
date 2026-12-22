import { layers, namedFlavor, type Flavor } from "@protomaps/basemaps";
import type { StyleSpecification } from "maplibre-gl";
import { MAPA_ASSETS_URL, MAPA_PMTILES_URL, type RegiaoId } from "./config";

export const FONTE_BASE = "protomaps";

/** Fontes disponíveis nos glyphs da Protomaps (para as camadas do painel). */
export const FONTE_TEXTO = ["Noto Sans Regular"];
export const FONTE_TEXTO_FORTE = ["Noto Sans Medium"];

/**
 * Tema "light" da Protomaps ajustado ao frame "gmap" do Figma (fundo #F1EFEA):
 * base calma, em tons quentes e dessaturados, para as áreas coloridas do painel
 * (status e cobertura VTEX) terem destaque. Ruas brancas com contorno areia,
 * água azul-acinzentada, verdes suaves, rótulos em cinza.
 */
const flavor: Flavor = {
  ...namedFlavor("light"),
  background: "#F1EFEA",
  earth: "#F1EFEA",
  park_a: "#E1E8D8",
  park_b: "#D3E2C8",
  wood_a: "#E0E8D8",
  wood_b: "#D0E0C4",
  scrub_a: "#E4EAD9",
  scrub_b: "#D6E3CB",
  hospital: "#EFE3E1",
  industrial: "#E9E5DE",
  school: "#ECE6DA",
  pedestrian: "#ECE9E2",
  zoo: "#DDE6D6",
  aerodrome: "#E6E4DF",
  runway: "#F3F1EC",
  water: "#BCD7E2",
  buildings: "#E3DFD7",
  other: "#F8F7F4",
  minor_service: "#F8F7F4",
  minor_a: "#F8F7F4",
  minor_b: "#FFFFFF",
  minor_service_casing: "#E3DED4",
  minor_casing: "#E3DED4",
  link_casing: "#DCD6CA",
  major_casing_early: "#DCD6CA",
  major_casing_late: "#DCD6CA",
  highway_casing_early: "#D4CDBE",
  highway_casing_late: "#D4CDBE",
  railway: "#BDB8AE",
  boundaries: "#B9B3A8",
  roads_label_minor: "#8A8580",
  roads_label_major: "#7A756F",
  subplace_label: "#8A8580",
  subplace_label_halo: "#F1EFEA",
  city_label: "#5F6368",
  city_label_halo: "#F1EFEA",
  landcover: {
    ...namedFlavor("light").landcover!,
    urban_area: "rgba(236, 233, 226, 1)",
    forest: "rgba(214, 228, 204, 1)",
    grassland: "rgba(224, 234, 214, 1)",
    farmland: "rgba(228, 234, 216, 1)",
    scrub: "rgba(230, 234, 218, 1)",
  },
};

/** Camadas da base que poluem o painel (pontos de interesse). */
const OCULTAS = new Set(["pois"]);

export function estiloBase(regiao: RegiaoId): StyleSpecification {
  return {
    version: 8,
    glyphs: `${MAPA_ASSETS_URL}/fonts/{fontstack}/{range}.pbf`,
    sprite: `${MAPA_ASSETS_URL}/sprites/v4/light`,
    sources: {
      [FONTE_BASE]: {
        type: "vector",
        url: `pmtiles://${MAPA_PMTILES_URL[regiao]}`,
        attribution:
          '<a href="https://protomaps.com" target="_blank" rel="noreferrer">Protomaps</a> © <a href="https://openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
      },
    },
    layers: layers(FONTE_BASE, flavor, { lang: "pt" }).filter((l) => !OCULTAS.has(l.id)),
  };
}

/** Primeira camada de rótulos da base: as áreas do painel entram abaixo dela (nomes de rua por cima). */
export const ANTES_DOS_ROTULOS = "address_label";
