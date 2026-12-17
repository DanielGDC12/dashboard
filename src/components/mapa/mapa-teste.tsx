"use client";

import { useCallback, useState } from "react";
import { MAPA_PMTILES_URL, REGIOES, type RegiaoId } from "@/lib/mapa/config";
import { MapaBase, type MapaBaseStatus } from "./mapa-base";

const STATUS_TEXTO: Record<MapaBaseStatus, { texto: string; cor: string }> = {
  carregando: { texto: "Carregando mapa base…", cor: "bg-atencao-claro text-atencao-texto border-atencao" },
  ok: { texto: "Mapa base carregado (Range + CORS OK)", cor: "bg-verde-claro text-verde border-verde" },
  erro: { texto: "Falha ao carregar o mapa base", cor: "bg-erro-claro text-erro border-erro" },
};

/** Página temporária para validar o mapa base hospedado. */
export function MapaTeste() {
  const [regiao, setRegiao] = useState<RegiaoId>("sp");
  const [status, setStatus] = useState<MapaBaseStatus>("carregando");
  const onStatus = useCallback((s: MapaBaseStatus) => setStatus(s), []);
  // Fallback: o estado pode guardar uma região que saiu do config (ex.: "rj" após hot reload)
  const ids = Object.keys(REGIOES) as RegiaoId[];
  const r = REGIOES[regiao] ?? REGIOES[ids[0]];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {ids.length > 1 && ids.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => setRegiao(id)}
            className={`rounded-full border px-4 py-1.5 text-[14px] font-semibold transition ${
              REGIOES[id] === r ? "border-verde bg-verde text-white" : "border-borda-forte bg-white text-grafite hover:border-verde"
            }`}
          >
            {REGIOES[id].nome}
          </button>
        ))}
        {ids.length === 1 && (
          <span className="text-[14px] font-semibold text-grafite">{r.nome}</span>
        )}
        <span className={`ml-auto rounded-full border px-3 py-1 text-[12.5px] font-semibold ${STATUS_TEXTO[status].cor}`}>
          {STATUS_TEXTO[status].texto}
        </span>
      </div>

      <MapaBase
        centro={r.centro}
        zoom={r.zoom}
        onStatus={onStatus}
        className="h-[560px] rounded-[10px] border border-borda"
      />

      <p className="break-all font-mono text-[11px] text-texto-secundario">{MAPA_PMTILES_URL}</p>
    </div>
  );
}
