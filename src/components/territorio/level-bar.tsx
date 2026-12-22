import type { ReactNode } from "react";
import Link from "next/link";
import type { AreaStatus } from "@/lib/territorio/status";
import { ChevronDownIcon, ChevronRightIcon } from "./icons";
import { ProgressBar } from "./ui";

/*
 * Seletor de nível (Figma "lvbar"): País › Estado › Cidade › Zona › Bairro.
 * Cards de 86,5 px; o nível atual fica em #FAFCE8 com borda 2 px #D4ED31 e abre
 * a lista de irmãos; o próximo nível aparece tracejado ("Escolha no mapa…").
 */

export type Irmao = { nome: string; href: string; status: AreaStatus };

export type Nivel = {
  rotulo: string;
  nome: string;
  href: string;
  /** null = sem % (zona) */
  pct: number | null;
  status: AreaStatus;
  irmaos?: Irmao[];
};

export function LevelBar({
  niveis,
  proximo,
  proximoDica = "Escolha no mapa ou na lista",
  acoes,
}: {
  niveis: Nivel[];
  /** rótulo do próximo nível (ESTADO, CIDADE, BAIRRO) */
  proximo?: string;
  proximoDica?: string;
  acoes?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <nav aria-label="Nível do território" className="-mx-5 overflow-x-auto px-5 pb-1 lg:mx-0 lg:overflow-visible lg:px-0">
        <ol className="flex items-center gap-2">
          {niveis.map((n, i) => {
            const atual = i === niveis.length - 1;
            return (
              <li key={n.rotulo} className="flex items-center gap-2">
                {i > 0 && <ChevronRightIcon className="size-4 shrink-0 text-texto-secundario" />}
                {atual ? <NivelAtual nivel={n} /> : <NivelLink nivel={n} />}
              </li>
            );
          })}
          {proximo && (
            <li className="flex items-center gap-2">
              <ChevronRightIcon className="size-4 shrink-0 text-texto-secundario" />
              <div className="flex h-[86.5px] shrink-0 flex-col whitespace-nowrap justify-center rounded-[10px] border border-dashed border-borda bg-white px-[13px] text-texto-secundario">
                <span className="text-[11px] font-bold uppercase leading-4 tracking-[0.6px]">{proximo}</span>
                <span className="mt-1 text-[14px] font-semibold leading-[20.3px]">{proximoDica}</span>
              </div>
            </li>
          )}
        </ol>
      </nav>
      {acoes && <div className="flex flex-wrap gap-2">{acoes}</div>}
    </div>
  );
}

function Conteudo({ nivel, seta }: { nivel: Nivel; seta?: boolean }) {
  return (
    <>
      <span className="text-[11px] font-bold uppercase leading-4 tracking-[0.6px] text-texto-secundario">{nivel.rotulo}</span>
      <span className="mt-1 flex items-center gap-2 text-[16px] font-bold leading-[23.2px] text-grafite">
        <span className="truncate">{nivel.nome}</span>
        {seta && <ChevronDownIcon className="size-3.5 shrink-0 transition group-open:rotate-180" />}
      </span>
      {nivel.pct !== null ? (
        <span className="mt-1 flex items-center gap-2.5">
          <span className={`text-[12px] font-bold leading-[17.4px] ${nivel.status === "liberado" ? "text-verde" : "text-[#3F4A00]"}`}>
            {nivel.status === "fechado" ? "—" : `${nivel.pct}%`}
          </span>
          <ProgressBar value={nivel.pct} status={nivel.status} className="h-1 w-[87px]" />
        </span>
      ) : (
        <span className="mt-1 text-[12px] leading-[17.4px] text-texto-secundario">opcional</span>
      )}
    </>
  );
}

const CARD = "flex h-[86.5px] min-w-[148px] max-w-[240px] shrink-0 flex-col justify-center rounded-[10px] px-[13px]";

function NivelLink({ nivel }: { nivel: Nivel }) {
  return (
    <Link
      href={nivel.href}
      className={`${CARD} border border-borda bg-white transition hover:border-grafite focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde`}
    >
      <Conteudo nivel={nivel} />
    </Link>
  );
}

function NivelAtual({ nivel }: { nivel: Nivel }) {
  const irmaos = nivel.irmaos ?? [];
  if (irmaos.length <= 1) {
    return (
      <div aria-current="page" className={`${CARD} border-2 border-limao bg-limao-claro`}>
        <Conteudo nivel={nivel} />
      </div>
    );
  }
  return (
    <details className="group relative">
      <summary
        aria-current="page"
        className={`${CARD} cursor-pointer list-none border-2 border-limao bg-limao-claro focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde [&::-webkit-details-marker]:hidden`}
      >
        <Conteudo nivel={nivel} seta />
      </summary>
      <ul className="absolute left-0 top-[92px] z-30 max-h-80 min-w-[220px] overflow-auto rounded-[10px] border border-borda bg-white py-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
        {irmaos.map((i) => (
          <li key={i.href}>
            <Link
              href={i.href}
              aria-current={i.nome === nivel.nome ? "true" : undefined}
              className={`flex items-center justify-between gap-4 px-4 py-2 text-[15px] hover:bg-fundo-bloco ${
                i.nome === nivel.nome ? "font-bold text-grafite" : i.status === "fechado" ? "text-desabilitado-texto" : "text-grafite"
              }`}
            >
              {i.nome}
              <span aria-hidden className={`size-2 rounded-full ${DOT[i.status]}`} />
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}

const DOT: Record<AreaStatus, string> = {
  liberado: "bg-verde",
  parcial: "bg-[#C1D82B]",
  fechado: "bg-[#A8ADB0]",
};
