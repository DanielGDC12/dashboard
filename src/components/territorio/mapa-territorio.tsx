"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { useRouter } from "next/navigation";
import type {
  ExpressionSpecification,
  GeoJSONSource,
  Map as MapLibreMap,
  MapGeoJSONFeature,
  MapLayerMouseEvent,
} from "maplibre-gl";
import { MapaBase } from "@/components/mapa/mapa-base";
import { REGIOES, type RegiaoId } from "@/lib/mapa/config";
import { ANTES_DOS_ROTULOS, FONTE_TEXTO, FONTE_TEXTO_FORTE } from "@/lib/mapa/estilo";
import { DIVERGENCIA_TEXTO, totalDivergencias, type Divergencia, type TotaisDivergencia } from "@/lib/territorio/comparacao";
import { diaCurto, fmt, formatCep, statusLabel, type AreaStatus } from "@/lib/territorio/status";
import { VtexTag } from "./vtex";
import { matches, useFiltroAtual } from "./filtro";
import { useMapaFoco } from "./mapa-foco";

/*
 * Mapa do Território (MapLibre + base PMTiles) para Estado, Cidade e Bairro.
 *
 * Camadas sobre a base:
 *  · Regiões de CEP-5 da Grande SP ou do Rio (IBGE/CNEFE 2022), estáticas em REGIOES[regiao].regioesCepUrl.
 *  · Aba "Áreas de entrega": CEP-5 coloridos pelo status das ruas do DER (rua.cep).
 *  · Aba "CEPs na VTEX": CEP-5 pela fatia dos endereços com entrega na VTEX
 *    (faixas das tabelas de frete exportadas da VTEX; vale a união das tabelas).
 *  · Rótulos das áreas do nível (cidades, bairros) com o % liberado; clique navega.
 *  · Ruas (CEP-8 do CNEFE): no Bairro todas; acima, só as que divergem da VTEX
 *    (dias diferentes, liberada sem entrega na VTEX, ou fechada com entrega).
 *  · CEP em foco (busca): o mapa voa até ele e mostra um cartão com a resposta da VTEX.
 */

export type RuaMapa = {
  id: number;
  nome: string;
  cep: string;
  liberada: boolean;
  /** dias de entrega no painel (só valem se liberada) e na VTEX */
  dias: number[];
  vtexDias: number[];
  divergencia: Divergencia | null;
  ponto: [number, number];
  href: string;
};

export type DivergenciasVtex = TotaisDivergencia;

export type RotuloMapa = {
  chave: string;
  nome: string;
  status: AreaStatus;
  /** texto da 2ª linha (ex.: "72%", "fechado") */
  valor: string;
  href: string;
  posicao: [number, number];
};

/** Dias no tooltip da rua: "Seg, Qua" ou o texto de quando não há entrega. */
const textoDias = (dias: number[], vazio: string) => (dias.length ? dias.map(diaCurto).join(", ") : vazio);

type Aba = "areas" | "vtex";

type Dica = {
  x: number;
  y: number;
  cep5: string;
  municipio: string;
  n: number;
  cobertura: number;
  tabelas: string[];
} | null;

const FONTE_CEP = "regioes-cep";
const FONTE_ROTULOS = "rotulos-areas";
const FONTE_RUAS = "ruas";
const FONTE_FOCO = "foco-cep";
const COR_DIVERGENCIA = "#F2BE22"; // "atenção" do design system

const STATUS_FILL: Record<AreaStatus, string> = {
  liberado: "rgba(0, 87, 72, 0.45)",
  parcial: "rgba(193, 216, 43, 0.6)",
  fechado: "rgba(168, 173, 176, 0.3)",
};
const STATUS_LINHA: Record<AreaStatus, string> = { liberado: "#005748", parcial: "#8FA312", fechado: "#8C9195" };
const STATUS_TEXTO: Record<AreaStatus, string> = { liberado: "#005748", parcial: "#3F4A00", fechado: "#7A5600" };

const LEGENDA_STATUS: { status: AreaStatus; box: string }[] = [
  { status: "liberado", box: "bg-[rgba(0,87,72,0.45)] border border-verde" },
  { status: "parcial", box: "bg-[rgba(193,216,43,0.6)] border border-[#8FA312]" },
  { status: "fechado", box: "bg-[rgba(168,173,176,0.3)] border border-dashed border-[#8C9195]" },
];

/** Cobertura VTEX: rampa sequencial de um tom (azul, fora das cores de status). */
const RAMPA_VTEX: [number, string][] = [
  [0.01, "#D3E4F8"],
  [0.5, "#7FB1EC"],
  [1, "#1F6FCB"],
];
const RAMPA_CSS = `linear-gradient(90deg, ${RAMPA_VTEX.map(([, c]) => c).join(", ")})`;
const COR_VTEX: ExpressionSpecification = [
  "interpolate",
  ["linear"],
  ["get", "cobertura"],
  ...RAMPA_VTEX.flat(),
] as unknown as ExpressionSpecification;

function statusDoCep(liberadas: number, total: number): AreaStatus {
  if (liberadas === 0) return "fechado";
  return liberadas >= total ? "liberado" : "parcial";
}

/** Trocar de região (SP ↔ RJ) monta um mapa novo: base, limites e regiões de CEP são outros. */
export function MapaTerritorio(props: ComponentProps<typeof MapaDaRegiao>) {
  return <MapaDaRegiao key={props.regiao} {...props} />;
}

function MapaDaRegiao({
  regiao,
  limites,
  statusCep5,
  rotulos,
  rotulosLegenda,
  pontoLegenda,
  semPosicao = 0,
  nivel,
  ruas = [],
  divergencias,
}: {
  regiao: RegiaoId;
  limites: [[number, number], [number, number]];
  /** CEP-5 → [ruas liberadas, ruas] do DER nesta visão */
  statusCep5: Record<string, [number, number]>;
  rotulos: RotuloMapa[];
  rotulosLegenda: Record<AreaStatus, string>;
  pontoLegenda?: string;
  /** áreas do nível sem posição conhecida no mapa */
  semPosicao?: number;
  /** "cidades", "bairros"… (para o aviso de áreas sem posição) */
  nivel: string;
  ruas?: RuaMapa[];
  divergencias?: DivergenciasVtex | null;
}) {
  const router = useRouter();
  const filtro = useFiltroAtual();
  const [aba, setAba] = useState<Aba>("areas");
  const [mapa, setMapa] = useState<MapLibreMap | null>(null);
  const [carregandoCep, setCarregandoCep] = useState(true);
  const [dica, setDica] = useState<Dica>(null);
  const [ruaDica, setRuaDica] = useState<{ x: number; y: number; nome: string; cep: string; painel: string; vtex: string; divergencia: Divergencia | null } | null>(null);
  const hoverId = useRef<number | string | null>(null);
  const mapaFoco = useMapaFoco();
  const foco = mapaFoco?.foco ?? null;

  // Status por CEP-5 (dados do DER desta visão)
  const statusCeps = useMemo(() => {
    const porStatus: Record<AreaStatus, string[]> = { liberado: [], parcial: [], fechado: [] };
    for (const [c5, [lib, tot]] of Object.entries(statusCep5)) porStatus[statusDoCep(lib, tot)].push(c5);
    return porStatus;
  }, [statusCep5]);

  // Expressões dependentes dos dados (estáveis enquanto a visão não muda)
  const exprStatus = useMemo(() => {
    const casos: (string | string[])[] = [];
    for (const s of ["liberado", "parcial", "fechado"] as AreaStatus[]) {
      if (statusCeps[s].length) casos.push(statusCeps[s], s);
    }
    return (casos.length ? ["match", ["get", "cep5"], ...casos, ""] : ["literal", ""]) as ExpressionSpecification;
  }, [statusCeps]);

  const onPronto = useCallback(
    (m: MapLibreMap) => {
      m.addSource(FONTE_CEP, { type: "geojson", data: REGIOES[regiao].regioesCepUrl, attribution: "IBGE · CNEFE 2022" });
      m.addSource(FONTE_ROTULOS, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addSource(FONTE_RUAS, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addSource(FONTE_FOCO, { type: "geojson", data: { type: "FeatureCollection", features: [] } });

      const antes = m.getLayer(ANTES_DOS_ROTULOS) ? ANTES_DOS_ROTULOS : undefined;
      const status: ExpressionSpecification = exprStatus;

      // --- CEPs na VTEX (cobertura) ---------------------------------------------
      m.addLayer(
        {
          id: "vtex-fill",
          type: "fill",
          source: FONTE_CEP,
          filter: [">", ["get", "cobertura"], 0],
          paint: { "fill-color": COR_VTEX, "fill-opacity": 0.6 },
        },
        antes,
      );

      // --- Áreas de entrega (status do DER) ----------------------------------
      const comStatus: ExpressionSpecification = ["!=", status, ""];
      m.addLayer(
        {
          id: "status-fill",
          type: "fill",
          source: FONTE_CEP,
          filter: comStatus,
          paint: {
            "fill-color": ["match", status, "liberado", STATUS_FILL.liberado, "parcial", STATUS_FILL.parcial, STATUS_FILL.fechado],
          },
        },
        antes,
      );
      m.addLayer(
        {
          id: "status-linha",
          type: "line",
          source: FONTE_CEP,
          filter: ["all", comStatus, ["!=", status, "fechado"]],
          paint: {
            "line-color": ["match", status, "liberado", STATUS_LINHA.liberado, STATUS_LINHA.parcial],
            "line-width": 1.2,
          },
        },
        antes,
      );
      m.addLayer(
        {
          id: "status-linha-fechado",
          type: "line",
          source: FONTE_CEP,
          filter: ["==", status, "fechado"],
          paint: { "line-color": STATUS_LINHA.fechado, "line-width": 1.2, "line-dasharray": [3, 2] },
        },
        antes,
      );

      // --- Limites de CEP-5 e destaque do hover ------------------------------
      m.addLayer(
        {
          id: "cep-limites",
          type: "line",
          source: FONTE_CEP,
          minzoom: 10,
          paint: {
            "line-color": "#FFFFFF",
            "line-opacity": ["interpolate", ["linear"], ["zoom"], 10, 0.35, 13, 0.9],
            "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.4, 14, 1.4],
          },
        },
        antes,
      );
      m.addLayer({
        id: "cep-hover",
        type: "line",
        source: FONTE_CEP,
        paint: {
          "line-color": "#2C2C2C",
          "line-width": ["case", ["boolean", ["feature-state", "hover"], false], 2, 0],
        },
      });
      m.addLayer({
        id: "cep-codigo",
        type: "symbol",
        source: FONTE_CEP,
        minzoom: 13.5,
        layout: { "text-field": ["get", "cep5"], "text-font": FONTE_TEXTO, "text-size": 11 },
        paint: { "text-color": "#6B6B6B", "text-halo-color": "rgba(255,255,255,0.85)", "text-halo-width": 1.2 },
      });

      // --- Rótulos -------------------------------------------------------------
      m.addLayer({
        id: "ruas-ponto",
        type: "circle",
        source: FONTE_RUAS,
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 3.5, 15, 6],
          "circle-color": ["case", ["get", "liberada"], STATUS_LINHA.liberado, "#A8ADB0"],
          "circle-stroke-color": ["case", ["get", "divergente"], COR_DIVERGENCIA, "#FFFFFF"],
          "circle-stroke-width": ["case", ["get", "divergente"], 3, 1.5],
        },
      });
      m.addLayer({
        id: "ruas-rotulo",
        type: "symbol",
        source: FONTE_RUAS,
        minzoom: 14.5,
        layout: {
          "text-field": ["get", "nome"],
          "text-font": FONTE_TEXTO,
          "text-size": 11.5,
          "text-anchor": "left",
          "text-offset": [0.8, 0],
          "text-optional": true,
        },
        paint: { "text-color": "#2C2C2C", "text-halo-color": "rgba(255,255,255,0.95)", "text-halo-width": 1.5 },
      });
      m.addLayer({
        id: "areas-ponto",
        type: "circle",
        source: FONTE_ROTULOS,
        paint: {
          "circle-radius": 5,
          "circle-color": ["match", ["get", "status"], "liberado", STATUS_LINHA.liberado, "parcial", "#C1D82B", "#A8ADB0"],
          "circle-stroke-color": "#FFFFFF",
          "circle-stroke-width": 2,
        },
      });
      m.addLayer({
        id: "areas-rotulo",
        type: "symbol",
        source: FONTE_ROTULOS,
        layout: {
          "text-field": [
            "format",
            ["get", "nome"],
            { "text-font": ["literal", FONTE_TEXTO], "font-scale": 1 },
            "\n",
            {},
            ["get", "valor"],
            {
              "text-font": ["literal", FONTE_TEXTO_FORTE],
              "text-color": ["match", ["get", "status"], "liberado", STATUS_TEXTO.liberado, "parcial", STATUS_TEXTO.parcial, STATUS_TEXTO.fechado],
            },
          ],
          "text-size": 13,
          "text-line-height": 1.25,
          "text-anchor": "bottom",
          "text-offset": [0, -0.7],
          "text-padding": 4,
        },
        paint: { "text-color": "#202124", "text-halo-color": "rgba(255,255,255,0.95)", "text-halo-width": 1.8 },
      });

      // --- CEP em foco (busca) -------------------------------------------------------
      m.addLayer({
        id: "foco-cep5",
        type: "line",
        source: FONTE_CEP,
        filter: ["==", ["get", "cep5"], ""],
        paint: { "line-color": "#2C2C2C", "line-width": 2.5, "line-dasharray": [2, 1.5] },
      });
      m.addLayer({
        id: "foco-ponto",
        type: "circle",
        source: FONTE_FOCO,
        paint: {
          "circle-radius": 8,
          "circle-color": "#2C2C2C",
          "circle-stroke-color": "#D4ED31",
          "circle-stroke-width": 3,
        },
      });

      // --- Interação -------------------------------------------------------------
      // camada invisível para o hover em todo o polígono (fill transparente)
      m.addLayer(
        { id: "cep-limites-hit", type: "fill", source: FONTE_CEP, paint: { "fill-color": "#000", "fill-opacity": 0 } },
        "cep-hover",
      );

      const limparHover = () => {
        if (hoverId.current !== null) m.setFeatureState({ source: FONTE_CEP, id: hoverId.current }, { hover: false });
        hoverId.current = null;
      };
      const sobreCep = (e: MapLayerMouseEvent) => {
        const f = e.features?.[0] as MapGeoJSONFeature | undefined;
        if (!f || f.id === undefined) return;
        if (hoverId.current !== f.id) {
          limparHover();
          hoverId.current = f.id;
          m.setFeatureState({ source: FONTE_CEP, id: f.id }, { hover: true });
        }
        const p = f.properties as Record<string, unknown>;
        setDica({
          x: e.point.x,
          y: e.point.y,
          cep5: String(p.cep5),
          municipio: String(p.municipio ?? ""),
          n: Number(p.n ?? 0),
          cobertura: Number(p.cobertura ?? 0),
          tabelas: p.tabelas ? String(p.tabelas).split(",") : [],
        });
      };
      m.on("mousemove", "cep-limites-hit", sobreCep);
      m.on("mouseleave", "cep-limites-hit", () => {
        limparHover();
        setDica(null);
      });
      m.on("mouseenter", "areas-rotulo", () => (m.getCanvas().style.cursor = "pointer"));
      m.on("mouseleave", "areas-rotulo", () => (m.getCanvas().style.cursor = ""));
      m.on("mouseenter", "areas-ponto", () => (m.getCanvas().style.cursor = "pointer"));
      m.on("mouseleave", "areas-ponto", () => (m.getCanvas().style.cursor = ""));
      const irPara = (e: MapLayerMouseEvent) => {
        const href = e.features?.[0]?.properties?.href;
        if (typeof href === "string") router.push(href);
      };
      m.on("click", "areas-rotulo", irPara);
      m.on("click", "areas-ponto", irPara);
      m.on("click", "ruas-ponto", irPara);
      m.on("mouseenter", "ruas-ponto", (e) => {
        m.getCanvas().style.cursor = "pointer";
        const p = e.features?.[0]?.properties;
        if (p) setRuaDica({ x: e.point.x, y: e.point.y, nome: String(p.nome), cep: String(p.cep), painel: String(p.painel), vtex: String(p.vtex), divergencia: (p.divergencia || null) as Divergencia | null });
      });
      m.on("mouseleave", "ruas-ponto", () => {
        m.getCanvas().style.cursor = "";
        setRuaDica(null);
      });

      m.on("sourcedata", (e) => {
        if (e.sourceId === FONTE_CEP && e.isSourceLoaded) setCarregandoCep(false);
      });

      setMapa(m);
    },
    // o mapa nasce uma vez por visão; mudanças de dados entram pelos efeitos abaixo
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Dados dos rótulos
  useEffect(() => {
    if (!mapa) return;
    (mapa.getSource(FONTE_ROTULOS) as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: rotulos.map((r) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: r.posicao },
        properties: { chave: r.chave, nome: r.nome, status: r.status, valor: r.valor, href: r.href },
      })),
    });
    (mapa.getSource(FONTE_RUAS) as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: ruas.map((r) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: r.ponto },
        properties: {
          nome: r.nome,
          cep: r.cep,
          liberada: r.liberada,
          painel: r.liberada ? textoDias(r.dias, "liberada, sem dias") : "fechada",
          vtex: textoDias(r.vtexDias, "sem entrega"),
          divergente: r.divergencia !== null,
          divergencia: r.divergencia ?? "",
          href: r.href,
        },
      })),
    });
  }, [mapa, rotulos, ruas]);

  // CEP em foco: se for desta região, voa até ele, marca o ponto e contorna o CEP-5
  useEffect(() => {
    if (!mapa) return;
    (mapa.getSource(FONTE_FOCO) as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: foco?.ponto ? [{ type: "Feature", geometry: { type: "Point", coordinates: foco.ponto }, properties: {} }] : [],
    });
    mapa.setFilter("foco-cep5", ["==", ["get", "cep5"], foco?.cep5 ?? ""]);
    if (foco?.limites && foco.regiao === regiao) mapa.fitBounds(foco.limites, { padding: 70, maxZoom: 15.5, essential: true });
  }, [mapa, foco, regiao]);

  // Status do DER (muda com a visão)
  useEffect(() => {
    if (!mapa) return;
    const comStatus: ExpressionSpecification = ["!=", exprStatus, ""];
    mapa.setFilter("status-fill", comStatus);
    mapa.setFilter("status-linha", ["all", comStatus, ["!=", exprStatus, "fechado"]]);
    mapa.setFilter("status-linha-fechado", ["==", exprStatus, "fechado"]);
    mapa.setPaintProperty("status-fill", "fill-color", [
      "match", exprStatus, "liberado", STATUS_FILL.liberado, "parcial", STATUS_FILL.parcial, STATUS_FILL.fechado,
    ]);
    mapa.setPaintProperty("status-linha", "line-color", ["match", exprStatus, "liberado", STATUS_LINHA.liberado, STATUS_LINHA.parcial]);
  }, [mapa, exprStatus]);

  // Aba e filtro "Mostrar"
  useEffect(() => {
    if (!mapa) return;
    const vis = (on: boolean) => (on ? "visible" : "none");
    mapa.setLayoutProperty("vtex-fill", "visibility", vis(aba === "vtex"));
    for (const id of ["status-fill", "status-linha", "status-linha-fechado"]) mapa.setLayoutProperty(id, "visibility", vis(aba === "areas"));

    // filtro: apaga o que não bate (status das áreas e dos CEPs)
    const ativos = (["liberado", "parcial", "fechado"] as AreaStatus[]).filter((s) => matches(filtro, s));
    const statusOn: ExpressionSpecification = ["in", ["get", "status"], ["literal", ativos]];
    mapa.setPaintProperty("areas-rotulo", "text-opacity", ["case", statusOn, 1, 0.25]);
    mapa.setPaintProperty("areas-ponto", "circle-opacity", ["case", statusOn, 1, 0.25]);
    mapa.setPaintProperty("areas-ponto", "circle-stroke-opacity", ["case", statusOn, 1, 0.25]);
    const cepOn: ExpressionSpecification = ["in", exprStatus, ["literal", ativos]];
    mapa.setPaintProperty("status-fill", "fill-opacity", ["case", cepOn, 1, 0.2]);
    // ruas: liberada → "liberado", senão "fechado"; o chip "Regra própria" não se aplica aqui
    const ruaStatus: ExpressionSpecification = ["case", ["get", "liberada"], "liberado", "fechado"];
    const ruaOn: ExpressionSpecification =
      filtro === "propria" ? ["literal", true] : ["in", ruaStatus, ["literal", ativos]];
    mapa.setPaintProperty("ruas-ponto", "circle-opacity", ["case", ruaOn, 1, 0.2]);
    mapa.setPaintProperty("ruas-ponto", "circle-stroke-opacity", ["case", ruaOn, 1, 0.2]);
  }, [mapa, aba, filtro, exprStatus]);

  const comStatus = Object.keys(statusCep5).length;

  return (
    <MapaBase
      regiao={regiao}
      limites={limites}
      onPronto={onPronto}
      className="h-[360px] rounded-t-[10px] border border-b-0 border-borda md:h-[480px]"
    >
      {/* Abas no estilo Google Maps */}
      <div
        role="tablist"
        aria-label="Camada do mapa"
        className="absolute left-3.5 top-3.5 flex h-10 overflow-hidden rounded-[2px] bg-white font-[Roboto,Arial,sans-serif] text-[14px] leading-[18.2px] shadow-[0_1px_4px_rgba(0,0,0,0.3)]"
      >
        {(
          [
            ["areas", "Áreas de entrega"],
            ["vtex", "CEPs na VTEX"],
          ] as const
        ).map(([id, label], i) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={aba === id}
            onClick={() => setAba(id)}
            className={`flex cursor-pointer items-center px-[13px] transition ${i > 0 ? "border-l border-[#E6E6E6]" : ""} ${
              aba === id ? "font-bold text-black" : "font-medium text-[#565656] hover:bg-[#F5F5F5]"
            }`}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          disabled
          title="Mapa de calor: depende da fonte de demanda fora da área (Iota.Hub)"
          className="flex cursor-not-allowed items-center border-l border-[#E6E6E6] px-3 font-medium text-[#9A9A9A]"
        >
          Mapa de calor
        </button>
      </div>

      {carregandoCep && (
        <span className="absolute left-1/2 top-16 -translate-x-1/2 rounded-full bg-white/90 px-3 py-1 text-[12.5px] font-semibold text-texto-secundario shadow-sm">
          Carregando áreas de CEP…
        </span>
      )}

      {/* Legenda */}
      <div className="absolute bottom-[30px] left-3.5 max-w-[calc(100%-120px)] rounded-[8px] bg-white px-3.5 py-2 text-[12.5px] font-semibold leading-[18.1px] text-grafite shadow-[0_2px_6px_rgba(0,0,0,0.08),0_1px_2px_rgba(0,0,0,0.25)]">
        {aba === "areas" ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {LEGENDA_STATUS.map((l) => (
              <span key={l.status} className="flex items-center gap-1.5">
                <span aria-hidden className={`size-3.5 rounded-[3px] ${l.box}`} />
                {rotulosLegenda[l.status]}
              </span>
            ))}
            {pontoLegenda && (
              <span className="flex items-center gap-1.5">
                <span aria-hidden className="size-2.5 rounded-full bg-verde" />
                {pontoLegenda}
              </span>
            )}
            {(ruas.length > 0 || (divergencias && totalDivergencias(divergencias) > 0)) && (
              <span className="flex items-center gap-1.5">
                <span aria-hidden className="size-3 rounded-full border-[3px] bg-[#A8ADB0]" style={{ borderColor: COR_DIVERGENCIA }} />
                Diverge da VTEX
              </span>
            )}
            {divergencias && (
              <span className="w-full text-[11.5px] font-normal text-grafite">
                Painel × VTEX:{" "}
                {totalDivergencias(divergencias) === 0 ? (
                  "mesmos dias em todas as ruas desta visão"
                ) : (
                  <>
                    <strong>{fmt(divergencias.dias)}</strong> com dias diferentes ·{" "}
                    <strong>{fmt(divergencias.semVtex)}</strong> liberadas sem entrega na VTEX ·{" "}
                    <strong>{fmt(divergencias.comVtex)}</strong> fechadas com entrega na VTEX
                  </>
                )}
              </span>
            )}
            <span className="w-full text-[11.5px] font-normal text-texto-secundario">
              {comStatus
                ? `Regiões de CEP com ruas cadastradas (${fmt(comStatus)})`
                : "Nenhuma rua desta visão cai nas regiões de CEP do mapa"}
              {semPosicao > 0 && ` · ${fmt(semPosicao)} ${nivel} sem posição no mapa`}
            </span>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <span className="text-[11.5px] font-normal text-texto-secundario">0%</span>
              <span aria-hidden className="h-2.5 w-28 rounded-full" style={{ background: RAMPA_CSS, opacity: 0.85 }} />
              <span className="text-[11.5px] font-normal text-texto-secundario">100%</span>
              <span className="ml-1">dos endereços do CEP com entrega na VTEX</span>
            </div>
            <span className="text-[11.5px] font-normal text-texto-secundario">
              Sem cor = CEP fora das tabelas de frete · limites aproximados (IBGE)
            </span>
          </div>
        )}
      </div>

      {/* Tooltip do CEP-5 */}
      {dica && (
        <div
          className="pointer-events-none absolute z-10 w-[240px] rounded-[8px] bg-white px-3 py-2.5 text-[12.5px] leading-[1.35] text-grafite shadow-[0_4px_14px_rgba(0,0,0,0.16)]"
          style={{
            left: Math.min(dica.x + 14, (mapa?.getContainer().clientWidth ?? 9999) - 252),
            top: Math.max(dica.y - 10, 8),
          }}
        >
          <p className="font-mono text-[13px] font-semibold">CEP {dica.cep5}-xxx</p>
          <p className="text-texto-secundario">
            {dica.municipio} · {fmt(dica.n)} endereços
          </p>
          {aba === "areas" ? (
            <p className="mt-1.5">
              {statusCep5[dica.cep5] ? (
                <>
                  <strong>{statusLabel(statusDoCep(...statusCep5[dica.cep5]), "f")}</strong> ·{" "}
                  {fmt(statusCep5[dica.cep5][0])} de {fmt(statusCep5[dica.cep5][1])} ruas liberadas
                </>
              ) : (
                <span className="text-texto-secundario">Sem ruas cadastradas</span>
              )}
            </p>
          ) : (
            <div className="mt-1.5">
              <p>
                <strong className="tabular-nums">{Math.round(dica.cobertura * 100)}%</strong> dos endereços com entrega na VTEX
              </p>
              {dica.tabelas.length > 0 && (
                <p className="mt-0.5 text-[11px] text-texto-secundario">
                  {dica.tabelas.length === 1 ? "Tabela" : "Tabelas"} <span className="font-mono">{dica.tabelas.join(", ")}</span>
                </p>
              )}
            </div>
          )}
        </div>
      )}
      {/* Tooltip da rua */}
      {ruaDica && (
        <div
          className="pointer-events-none absolute z-10 w-[240px] rounded-[8px] bg-white px-3 py-2.5 text-[12.5px] leading-[1.35] text-grafite shadow-[0_4px_14px_rgba(0,0,0,0.16)]"
          style={{ left: Math.min(ruaDica.x + 14, (mapa?.getContainer().clientWidth ?? 9999) - 252), top: Math.max(ruaDica.y - 10, 8) }}
        >
          <p className="font-semibold">{ruaDica.nome}</p>
          <p className="font-mono text-texto-secundario">{formatCep(ruaDica.cep)}</p>
          <p className="mt-1.5">
            Painel: <strong>{ruaDica.painel}</strong> · VTEX: <strong>{ruaDica.vtex}</strong>
          </p>
          {ruaDica.divergencia && (
            <p className="mt-1 rounded-[4px] bg-atencao-claro px-2 py-1 text-[11.5px] text-atencao-texto">
              {DIVERGENCIA_TEXTO[ruaDica.divergencia]}
            </p>
          )}
        </div>
      )}

      {/* CEP em foco (busca) */}
      {foco && (
        <div className="absolute right-14 top-3.5 z-10 w-[260px] rounded-[8px] bg-white px-3.5 py-3 text-[12.5px] leading-[1.4] text-grafite shadow-[0_2px_10px_rgba(0,0,0,0.18)]">
          <div className="flex items-start justify-between gap-2">
            <p className="font-mono text-[15px] font-semibold">CEP {foco.formatado}</p>
            <button
              type="button"
              onClick={() => mapaFoco?.setFoco(null)}
              aria-label="Fechar"
              className="-mr-1 -mt-1 cursor-pointer rounded px-1.5 text-[16px] leading-none text-texto-secundario hover:bg-cinza"
            >
              ×
            </button>
          </div>
          <p className="text-texto-secundario">{foco.municipio ?? "Fora da área do mapa"}</p>
          <div className="mt-2">
            <VtexTag entrega={foco.vtex.temEntrega} />
          </div>
          {foco.vtex.tabelas.length > 0 && (
            <p className="mt-1.5 text-[11.5px] text-texto-secundario">
              {foco.vtex.tabelas.length === 1 ? "Tabela" : "Tabelas"} <span className="font-mono">{foco.vtex.tabelas.join(", ")}</span>
            </p>
          )}
          {(!foco.ponto || foco.regiao !== regiao) && (
            <p className="mt-1.5 text-[11.5px] text-texto-secundario">
              {!foco.limites || foco.regiao !== regiao
                ? "CEP fora da área deste mapa."
                : foco.conhecido
                  ? "Posição exata incerta no IBGE: mostrando a região do CEP."
                  : "CEP sem endereços no IBGE: mostrando a região do CEP."}
            </p>
          )}
        </div>
      )}
    </MapaBase>
  );
}
