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
  type VectorTileSource,
} from "maplibre-gl";
import { Protocol } from "pmtiles";
import { AlertaIcon } from "@/components/publicacoes/icons";
import { MAPA_PMTILES_URL, MAPLIBRE_WORKER_URL, REGIOES, type RegiaoId } from "@/lib/mapa/config";
import { FONTE_BASE, estiloBase } from "@/lib/mapa/estilo";

export type MapaBaseStatus = "carregando" | "ok" | "erro";

const protocolo = new Protocol();
let preparado = false;
function prepararMapLibre() {
  if (preparado) return;
  setWorkerUrl(MAPLIBRE_WORKER_URL);
  addProtocol("pmtiles", protocolo.tile as unknown as AddProtocolAction);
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
  /** "tentando": o aviso continua na tela até a nova tentativa dar certo ou falhar */
  const [falha, setFalha] = useState<"parado" | "tentando" | null>(null);
  /** muda só quando o mapa nem chegou a ser criado (navegador sem WebGL) */
  const [criacao, setCriacao] = useState(0);

  useEffect(() => {
    statusCb.current = onStatus;
    prontoCb.current = onPronto;
  }, [onStatus, onPronto]);

  // Cria o mapa uma vez (de novo só se a criação falhou)
  useEffect(() => {
    if (!container.current) return;
    prepararMapLibre();
    statusCb.current?.("carregando");

    const falhou = (msg: string) => {
      setFalha("parado");
      statusCb.current?.("erro", msg);
    };

    let m: MapLibreMap;
    try {
      m = new MapLibreMap({
        container: container.current,
        style: estiloBase(regiao),
        ...(limites ? { bounds: limites, fitBoundsOptions: { padding: 24 } } : { center: centro, zoom }),
        minZoom: 7,
        // mapa no meio de uma página longa: a rolagem rola a página; zoom com Ctrl/⌘ + rolagem
        cooperativeGestures: true,
        maxBounds: REGIOES[regiao].limites,
        attributionControl: { compact: true },
      });
    } catch (err) {
      // Sem WebGL o MapLibre nem nasce: o aviso fica só no mapa, o resto da tela segue.
      const msg = (err as Error).message;
      console.warn("[mapa-base]", msg);
      falhou(msg);
      return;
    }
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
        setFalha(null);
        statusCb.current?.("ok");
      }
    });
    m.on("error", (e) => {
      const msg = e.error?.message ?? "erro desconhecido";
      // Falha de rede/CORS no .pmtiles chega como erro do fetch. Fonte de letra ou camada
      // do painel que falhe não derruba o mapa: só a base conta.
      if (!carregou && (e as { sourceId?: string }).sourceId === FONTE_BASE) {
        // O pmtiles guarda a falha em cache: sem isto, toda nova tentativa repetiria o erro.
        protocolo.tiles.delete(MAPA_PMTILES_URL[regiao]);
        falhou(msg);
      }
      console.warn("[mapa-base]", msg);
    });

    mapa.current = m;
    return () => {
      m.remove();
      mapa.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- região e centro/zoom iniciais; mudanças vão pelo flyTo abaixo
  }, [criacao]);

  function tentarDeNovo() {
    setFalha("tentando");
    statusCb.current?.("carregando");
    const base = mapa.current?.getSource<VectorTileSource>(FONTE_BASE);
    // Recarrega só a base: as camadas do painel e o enquadramento continuam no lugar.
    if (base) base.setUrl(`pmtiles://${MAPA_PMTILES_URL[regiao]}`);
    else setCriacao((n) => n + 1);
  }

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
      {/* Figma "12 · Estados" › erro de mapa. z acima dos controles do MapLibre (z-index 2). */}
      {falha && (
        <div role="alert" className="absolute inset-0 z-[3] flex flex-col items-center justify-center bg-[#F1EFEA] p-6 text-center">
          <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-erro-claro text-erro">
            <AlertaIcon className="size-5" />
          </span>
          <p className="mt-[9px] text-[15px] font-bold leading-[21.8px] text-grafite">Não foi possível carregar o mapa</p>
          <p className="mt-[9px] text-[14px] leading-[20.3px] text-texto-secundario">A lista e a busca continuam funcionando.</p>
          <button
            type="button"
            onClick={tentarDeNovo}
            disabled={falha === "tentando"}
            className="mt-2.5 inline-flex h-[34px] cursor-pointer items-center rounded-full border border-verde bg-white px-4 text-[14px] font-semibold leading-none text-verde transition hover:bg-verde-claro focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde disabled:cursor-wait disabled:opacity-60"
          >
            {falha === "tentando" ? "Tentando…" : "Tentar de novo"}
          </button>
        </div>
      )}
    </div>
  );
}
