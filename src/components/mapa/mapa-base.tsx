"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Map as MapLibreMap,
  NavigationControl,
  ScaleControl,
  addProtocol,
  setWorkerUrl,
  type AddProtocolAction,
} from "maplibre-gl";
import { Protocol } from "pmtiles";
import { MAPLIBRE_WORKER_URL, REGIOES, type RegiaoId } from "@/lib/mapa/config";
import { FONTE_BASE, estiloBase } from "@/lib/mapa/estilo";

export type MapaBaseStatus = "carregando" | "ok" | "erro";

let preparado = false;
function prepararMapLibre() {
  if (preparado) return;
  setWorkerUrl(MAPLIBRE_WORKER_URL);
  addProtocol("pmtiles", new Protocol().tile as unknown as AddProtocolAction);
  preparado = true;
}

/**
 * Mapa base (MapLibre + PMTiles). Só o fundo; as camadas do painel
 * (regiões de CEP, ruas) entram depois sobre este componente.
 * A região define o arquivo e os limites do mapa e só vale na criação:
 * para trocá-la, monte de novo (key).
 */
export function MapaBase({
  regiao,
  centro,
  zoom,
  limites,
  onStatus,
  onPronto,
  className = "",
  children,
}: {
  regiao: RegiaoId;
  centro?: [number, number];
  zoom?: number;
  /** enquadramento inicial (tem precedência sobre centro/zoom) */
  limites?: [[number, number], [number, number]];
  onStatus?: (status: MapaBaseStatus, detalhe?: string) => void;
  /** chamado uma vez quando o estilo carregou: hora de adicionar as camadas do painel */
  onPronto?: (mapa: MapLibreMap) => void;
  className?: string;
  /** sobreposições em HTML (abas, legenda, tooltip) */
  children?: ReactNode;
}) {
  const container = useRef<HTMLDivElement>(null);
  const mapa = useRef<MapLibreMap | null>(null);
  const statusCb = useRef(onStatus);
  const prontoCb = useRef(onPronto);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    statusCb.current = onStatus;
    prontoCb.current = onPronto;
  }, [onStatus, onPronto]);

  // Cria o mapa uma vez
  useEffect(() => {
    if (!container.current) return;
    prepararMapLibre();
    statusCb.current?.("carregando");

    const m = new MapLibreMap({
      container: container.current,
      style: estiloBase(regiao),
      ...(limites ? { bounds: limites, fitBoundsOptions: { padding: 24 } } : { center: centro, zoom }),
      minZoom: 7,
      // mapa no meio de uma página longa: a rolagem rola a página; zoom com Ctrl/⌘ + rolagem
      cooperativeGestures: true,
      maxBounds: REGIOES[regiao].limites,
      attributionControl: { compact: true },
    });
    m.addControl(new NavigationControl({ showCompass: false }), "top-right");
    m.addControl(new ScaleControl({ unit: "metric" }), "bottom-right");
    m.on("load", () => {
      // o container pode ter mudado de tamanho entre a criação e o load (skeleton → layout)
      m.resize();
      if (limites) m.fitBounds(limites, { padding: 24, animate: false });
      prontoCb.current?.(m);
    });

    let carregou = false;
    m.on("sourcedata", (e) => {
      if (!carregou && e.sourceId === FONTE_BASE && e.isSourceLoaded) {
        carregou = true;
        setErro(null);
        statusCb.current?.("ok");
      }
    });
    m.on("error", (e) => {
      const msg = e.error?.message ?? "erro desconhecido";
      // Falha de rede/CORS no .pmtiles chega como erro do fetch
      if (!carregou) {
        setErro(msg);
        statusCb.current?.("erro", msg);
      }
      console.warn("[mapa-base]", msg);
    });

    mapa.current = m;
    return () => {
      m.remove();
      mapa.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- região e centro/zoom iniciais; mudanças vão pelo flyTo abaixo
  }, []);

  // Troca de região (chave em texto: arrays novos a cada render não disparam o efeito)
  const alvo = JSON.stringify(limites ?? [centro, zoom]);
  const primeiroAlvo = useRef(alvo);
  useEffect(() => {
    if (alvo === primeiroAlvo.current) return; // o mapa já nasceu enquadrado
    primeiroAlvo.current = alvo;
    const v = JSON.parse(alvo);
    if (limites) mapa.current?.fitBounds(v, { padding: 24, essential: true });
    else mapa.current?.flyTo({ center: v[0], zoom: v[1], essential: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `alvo` resume limites/centro/zoom
  }, [alvo]);

  return (
    <div className={`relative overflow-hidden bg-[#F1EFEA] ${className}`}>
      {/* size-full (não absolute): o CSS do MapLibre aplica position: relative em .maplibregl-map
          e, por não estar em @layer, vence as utilities do Tailwind */}
      <div ref={container} className="size-full" />
      {children}
      {erro && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#F1EFEA]/90 p-6">
          <p className="max-w-[460px] rounded-[8px] border border-erro bg-erro-claro px-4 py-3 text-[13px] leading-snug text-grafite">
            <strong className="block text-erro">Não foi possível carregar o mapa base.</strong>
            Verifique se o arquivo .pmtiles está acessível e com CORS liberado no servidor.
            <span className="mt-1 block font-mono text-[11px] text-texto-secundario">{erro}</span>
          </p>
        </div>
      )}
    </div>
  );
}
