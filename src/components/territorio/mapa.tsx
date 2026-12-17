import fs from "node:fs";
import path from "node:path";
import Link from "next/link";
import { STATUS_COLOR, type AreaStatus } from "@/lib/territorio/status";
import { MapaRotulo } from "./filtro";

/*
 * Mapa ilustrativo (Figma "gmap": 1062 × 480, fundo #F1EFEA, base OpenStreetMap).
 *
 * As bases vêm do Figma › Assets (mapa/09-brasil, mapa/14-estado-sp, …),
 * exportadas como SVG SEM o grupo de textos para `public/mapas/<arquivo>`.
 * Os rótulos são desenhados aqui, com os números do banco, nas posições do
 * layout (% da arte de 1060 × 508,8). Sem a arte, o mapa mostra um mosaico
 * clicável das áreas.
 */

type Ponto = { x: number; y: number };

type MapaConfig = {
  arquivo: string;
  /** nome da camada no Figma, para a instrução de exportação */
  figma: string;
  escala: string;
  pontos: Record<string, Ponto>;
};

/** Centro dos rótulos, em % da arte (Figma 02a e 02b). */
export const MAPAS: Record<string, MapaConfig> = {
  brasil: {
    arquivo: "mapas/brasil.svg",
    figma: "mapa/09-brasil",
    escala: "200 km",
    pontos: {
      SP: { x: 38.3, y: 47.3 },
      RJ: { x: 69.1, y: 49.4 },
      MG: { x: 54.1, y: 20.2 },
      PR: { x: 17.6, y: 78.5 },
      ES: { x: 79.1, y: 37.3 },
    },
  },
  "estado:SP": {
    arquivo: "mapas/estado-sp.svg",
    figma: "mapa/14-estado-sp",
    escala: "20 km",
    pontos: {
      "sao-paulo": { x: 52.8, y: 59.9 },
      osasco: { x: 42, y: 54.9 },
      "santo-andre": { x: 60.9, y: 70.5 },
      campinas: { x: 32.8, y: 15.7 },
      guarulhos: { x: 60.6, y: 43.9 },
      jundiai: { x: 42, y: 34.7 },
      "sao-bernardo-do-campo": { x: 55.9, y: 82.6 },
    },
  },
};

export type MapaArea = {
  /** chave do ponto no MAPAS (sigla, slug) */
  chave: string;
  nome: string;
  status: AreaStatus;
  pct: number;
  href: string;
  /** substitui o "NN%" do rótulo (ex.: ruas: "liberada") */
  valor?: string;
};

const ROTULO_COR: Record<AreaStatus, string> = {
  liberado: "text-verde",
  parcial: "text-[#3F4A00]",
  fechado: "text-[#7A5600]",
};

const LEGENDA: { status: AreaStatus; box: string }[] = [
  { status: "liberado", box: "bg-[rgba(0,87,72,0.45)] border border-verde" },
  { status: "parcial", box: "bg-[rgba(193,216,43,0.6)] border border-[#8FA312]" },
  { status: "fechado", box: "bg-[rgba(168,173,176,0.3)] border border-dashed border-[#8C9195]" },
];

function rotuloValor(a: MapaArea) {
  return a.valor ?? (a.status === "fechado" ? "fechado" : `${a.pct}%`);
}

function arteExiste(arquivo: string) {
  try {
    return fs.existsSync(path.join(process.cwd(), "public", arquivo));
  } catch {
    return false;
  }
}

export function Mapa({
  mapa,
  areas,
  rotulosLegenda,
  pontoLegenda,
}: {
  /** chave em MAPAS; sem chave (cidade, bairro) usa o mosaico */
  mapa?: string;
  areas: MapaArea[];
  rotulosLegenda: Record<AreaStatus, string>;
  /** item extra da legenda (ex.: "Cidade atendida") */
  pontoLegenda?: string;
}) {
  const cfg = mapa ? MAPAS[mapa] : undefined;
  const temArte = cfg ? arteExiste(cfg.arquivo) : false;

  return (
    <div className="relative h-[360px] overflow-hidden rounded-t-[10px] border border-b-0 border-borda bg-[#F1EFEA] md:h-[480px]">
      {temArte && cfg ? (
        <div className="absolute inset-x-0 top-[-15px] aspect-[1060/508.8] w-full">
          {/* eslint-disable-next-line @next/next/no-img-element -- SVG estático local, sem otimização */}
          <img src={`/${cfg.arquivo}`} alt="" className="absolute inset-0 size-full" />
          {areas.map((a) => {
            const p = cfg.pontos[a.chave];
            if (!p) return null;
            return (
              <MapaRotulo key={a.chave} status={a.status} style={{ left: `${p.x}%`, top: `${p.y}%` }}>
                <Link
                  href={a.href}
                  className="block rounded px-1 font-[Roboto,Arial,sans-serif] text-[13px] leading-[1.25] text-[#202124] hover:bg-white/70"
                >
                  {a.nome}
                  <span className={`block font-bold ${ROTULO_COR[a.status]}`}>
                    {rotuloValor(a)}
                  </span>
                </Link>
              </MapaRotulo>
            );
          })}
        </div>
      ) : (
        <Mosaico areas={areas} />
      )}

      {/* Abas no estilo Google Maps */}
      <div className="absolute left-3.5 top-3.5 flex h-10 overflow-hidden rounded-[2px] bg-white font-[Roboto,Arial,sans-serif] text-[14px] leading-[18.2px] shadow-[0_1px_4px_rgba(0,0,0,0.3)]">
        <span className="flex items-center px-[13px] font-bold text-black">Áreas de entrega</span>
        <button
          type="button"
          disabled
          title="Mapa de calor: depende da fonte de demanda fora da área (Iota.Hub)"
          className="flex cursor-not-allowed items-center border-l border-[#E6E6E6] px-3 font-medium text-[#9A9A9A]"
        >
          Mapa de calor
        </button>
      </div>

      {/* Legenda */}
      <div className="absolute bottom-[30px] left-3.5 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-[8px] bg-white px-3.5 py-2 text-[12.5px] font-semibold leading-[18.1px] text-grafite shadow-[0_2px_6px_rgba(0,0,0,0.08),0_1px_2px_rgba(0,0,0,0.25)]">
        {LEGENDA.map((l) => (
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
      </div>

      <p className="absolute bottom-0 right-0 bg-white/75 px-[5px] py-px font-[Roboto,Arial,sans-serif] text-[10px] leading-[13px] text-[#444]">
        {temArte && cfg
          ? `Mapa ilustrativo · limites aproximados · ${cfg.escala}`
          : cfg
            ? `Mapa ilustrativo pendente: exporte ${cfg.figma} do Figma para public/${cfg.arquivo}`
            : "Mapa ilustrativo deste nível ainda não desenhado"}
      </p>
    </div>
  );
}

/** Sem arte: as áreas como blocos clicáveis, na cor do status. */
function Mosaico({ areas }: { areas: MapaArea[] }) {
  return (
    <div
      className="absolute inset-0 flex items-center justify-center px-6 pb-20 pt-16"
      style={{
        backgroundImage:
          "linear-gradient(#e7e4dc 1px, transparent 1px), linear-gradient(90deg, #e7e4dc 1px, transparent 1px)",
        backgroundSize: "48px 48px",
      }}
    >
      <ul className="flex max-h-full max-w-[860px] flex-wrap content-center justify-center gap-2 overflow-auto">
        {areas.map((a) => (
          <li key={a.chave}>
            <MapaRotulo status={a.status}>
              <Link
                href={a.href}
                className="flex items-center gap-2 rounded-[6px] border bg-white/85 px-3 py-1.5 text-left text-[13px] leading-tight text-grafite shadow-sm transition hover:bg-white"
                style={{
                  borderColor: STATUS_COLOR[a.status],
                  borderStyle: a.status === "fechado" ? "dashed" : "solid",
                }}
              >
                <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: STATUS_COLOR[a.status] }} />
                <span className="font-semibold">{a.nome}</span>
                <span className={`font-bold ${ROTULO_COR[a.status]}`}>{rotuloValor(a)}</span>
              </Link>
            </MapaRotulo>
          </li>
        ))}
      </ul>
    </div>
  );
}
