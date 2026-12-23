import type { ReactNode } from "react";
import Link from "next/link";
import type { AreaStatus } from "@/lib/territorio/status";
import { EscolhaNivel, type Opcao } from "./escolha-nivel";
import { ChevronDownIcon, ChevronRightIcon } from "./icons";
import { ProgressBar } from "./ui";

/*
 * Seletor de nível (Figma "lvbar"): País › Estado › Cidade › Zona › Bairro.
 * Cards de 86,5 px; o nível atual fica em #FAFCE8 com borda 2 px #D4ED31 e abre
 * a lista de irmãos; o próximo nível aparece tracejado e abre a lista de áreas dele.
 */

export type Nivel = {
  rotulo: string;
  nome: string;
  href: string;
  /** null = sem % (zona) */
  pct: number | null;
  status: AreaStatus;
  irmaos?: Opcao[];
};

export function LevelBar({
  niveis,
  proximo,
  opcoes = [],
  acoes,
}: {
  niveis: Nivel[];
  /** rótulo do próximo nível (ESTADO, CIDADE, BAIRRO) */
  proximo?: string;
  /** áreas do próximo nível */
  opcoes?: Opcao[];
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
              {opcoes.length > 0 ? (
                <EscolhaNivel rotulo={proximo} opcoes={opcoes} className={`${PROXIMO} transition hover:border-grafite`}>
                  <span className="text-[11px] font-bold uppercase leading-4 tracking-[0.6px]">{proximo}</span>
                  <span className="mt-1 flex items-center gap-2 text-[16px] font-bold leading-[23.2px] text-grafite">
                    Escolher {proximo.toLowerCase()}
                    <ChevronDownIcon className="size-3.5 shrink-0" />
                  </span>
                </EscolhaNivel>
              ) : (
                <div className={PROXIMO}>
                  <span className="text-[11px] font-bold uppercase leading-4 tracking-[0.6px]">{proximo}</span>
                  <span className="mt-1 text-[14px] font-semibold leading-[20.3px]">Nada cadastrado</span>
                </div>
              )}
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
        {seta && <ChevronDownIcon className="size-3.5 shrink-0" />}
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

const PROXIMO =
  "flex h-[86.5px] shrink-0 flex-col justify-center whitespace-nowrap rounded-[10px] border border-dashed border-borda-forte bg-white px-[13px] text-texto-secundario";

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
    <EscolhaNivel rotulo={nivel.rotulo} opcoes={irmaos} atual={nivel.href} className={`${CARD} border-2 border-limao bg-limao-claro`}>
      <Conteudo nivel={nivel} seta />
    </EscolhaNivel>
  );
}
