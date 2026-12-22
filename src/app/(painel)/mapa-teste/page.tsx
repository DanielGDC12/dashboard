import { MapaTeste } from "@/components/mapa/mapa-teste";

/** Página temporária: valida o mapa base (PMTiles) antes de entrar nas telas de Território. */
export default function MapaTestePage() {
  return (
    <main className="flex w-full flex-col gap-[22px] px-5 pb-12 pt-6 lg:px-8 lg:pt-8">
      <div>
        <h1 className="text-[24px] font-bold text-grafite">Mapa base · teste</h1>
        <p className="text-[14px] text-texto-secundario">
          MapLibre + PMTiles (OpenStreetMap) · Grande São Paulo e Rio de Janeiro, até o zoom 14
        </p>
      </div>
      <MapaTeste />
    </main>
  );
}
