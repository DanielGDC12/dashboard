"use client";

import { createContext, use, useState, type ReactNode } from "react";
import type { ConsultaCep } from "@/lib/mapa/ceps";

/*
 * Liga a busca (embaixo do mapa) ao mapa: a busca por CEP põe o CEP "em foco"
 * e o mapa voa até ele. Sem provider (ou sem mapa MapLibre na visão), a busca
 * só mostra a resposta na lista.
 */

type Ctx = { foco: ConsultaCep | null; setFoco: (c: ConsultaCep | null) => void };
const MapaFocoContext = createContext<Ctx | null>(null);

export function MapaFocoProvider({ children }: { children: ReactNode }) {
  const [foco, setFoco] = useState<ConsultaCep | null>(null);
  return <MapaFocoContext value={{ foco, setFoco }}>{children}</MapaFocoContext>;
}

export function useMapaFoco() {
  return use(MapaFocoContext);
}
