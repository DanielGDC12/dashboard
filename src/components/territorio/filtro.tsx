"use client";

import { createContext, use, useState, type CSSProperties, type ReactNode } from "react";
import type { AreaStatus } from "@/lib/territorio/status";
import { EstadoVazio } from "@/components/painel/estados";
import { pillClass } from "./ui";

/*
 * Filtro "MOSTRAR" (chips) compartilhado entre mapa e tabela da mesma visão.
 */

export type FiltroKey = "todos" | AreaStatus | "propria";

type Ctx = { filtro: FiltroKey; setFiltro: (f: FiltroKey) => void };
const FiltroContext = createContext<Ctx | null>(null);

export function FiltroProvider({ children }: { children: ReactNode }) {
  const [filtro, setFiltro] = useState<FiltroKey>("todos");
  return <FiltroContext value={{ filtro, setFiltro }}>{children}</FiltroContext>;
}

function useFiltro() {
  const ctx = use(FiltroContext);
  if (!ctx) throw new Error("useFiltro fora do FiltroProvider");
  return ctx;
}

/** Filtro atual ("todos" fora de um FiltroProvider). */
export function useFiltroAtual(): FiltroKey {
  return use(FiltroContext)?.filtro ?? "todos";
}

export function matches(filtro: FiltroKey, status: AreaStatus, propria?: boolean) {
  if (filtro === "todos") return true;
  if (filtro === "propria") return !!propria;
  return status === filtro;
}

const DOT: Record<FiltroKey, string> = {
  todos: "bg-white",
  liberado: "bg-verde",
  parcial: "bg-[#C1D82B]",
  fechado: "bg-[#A8ADB0]",
  propria: "bg-[#2F6FA8]",
};

export type ChipOpcao = { key: FiltroKey; label: string; count: number };

/** Chips 36 px, raio 18, dot colorido + contador. Ativo = grafite. */
export function FiltroChips({ opcoes }: { opcoes: ChipOpcao[] }) {
  const { filtro, setFiltro } = useFiltro();
  return (
    <div className="flex flex-wrap items-center gap-2.5" role="group" aria-label="Mostrar">
      <span className="mr-1 text-[12px] font-bold uppercase leading-[17.4px] tracking-[0.6px] text-texto-secundario">
        Mostrar
      </span>
      {opcoes.map((o) => {
        const ativo = filtro === o.key;
        return (
          <button
            key={o.key}
            type="button"
            aria-pressed={ativo}
            onClick={() => setFiltro(o.key)}
            className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border px-4 text-[14px] font-semibold leading-[18.2px] transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde ${
              ativo ? "border-grafite bg-grafite text-white" : "border-[#D6D6D6] bg-white text-grafite hover:border-grafite"
            }`}
          >
            <span aria-hidden className={`size-[9px] rounded-full ${ativo && o.key === "todos" ? "bg-white" : DOT[o.key]}`} />
            {o.label}
            <span className="text-[12px] opacity-70">{o.count}</span>
          </button>
        );
      })}
    </div>
  );
}

export type Coluna = { label: string; align?: "left" | "right"; srOnly?: boolean };

export type Linha = {
  key: string;
  status: AreaStatus;
  propria?: boolean;
  /** vira o id do <tr> (âncora da busca: #rua-123) */
  anchorId?: string;
  celulas: ReactNode[];
};

/** Tabela com header em pílula #EEE (raio 17) e linhas de 59 px. Sem linhas, o estado vazio entra no lugar. */
export function AreaTable({ colunas, linhas, vazio }: { colunas: Coluna[]; linhas: Linha[]; vazio: string }) {
  const { filtro, setFiltro } = useFiltro();
  const visiveis = linhas.filter((l) => matches(filtro, l.status, l.propria));

  if (linhas.length === 0) return <EstadoVazio titulo={vazio} />;
  if (visiveis.length === 0) {
    return (
      <EstadoVazio
        titulo="Nada com esse filtro"
        acoes={
          <button type="button" onClick={() => setFiltro("todos")} className={pillClass("neutro")}>
            Limpar filtro
          </button>
        }
      />
    );
  }

  return (
    <div className="-mx-5 overflow-x-auto px-5">
      <table className="w-full min-w-[760px] border-separate border-spacing-0 text-left">
        <thead>
          <tr>
            {colunas.map((c, i) => (
              <th
                key={i}
                scope="col"
                className={`h-[34px] bg-cinza px-3 text-[13px] font-bold uppercase leading-4 tracking-[0.3px] text-grafite first:rounded-l-[17px] first:pl-[18px] last:rounded-r-[17px] ${
                  c.align === "right" ? "text-right" : ""
                }`}
              >
                {c.srOnly ? <span className="sr-only">{c.label}</span> : c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visiveis.map((l) => (
            <tr key={l.key} id={l.anchorId} className="scroll-mt-24 target:bg-limao-claro">
              {l.celulas.map((cel, i) => (
                <td
                  key={i}
                  className={`h-[59px] border-b border-[#EFEFEF] px-3 text-[14px] leading-[20.3px] first:pl-[18px] ${
                    colunas[i]?.align === "right" ? "text-right" : ""
                  }`}
                >
                  {cel}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Rótulo do mapa que apaga quando não bate com o filtro. */
export function MapaRotulo({
  status,
  style,
  children,
}: {
  status: AreaStatus;
  /** posição sobre a arte; sem `style`, o rótulo fica no fluxo (mosaico) */
  style?: CSSProperties;
  children: ReactNode;
}) {
  const { filtro } = useFiltro();
  const on = matches(filtro, status);
  const pos = style ? "absolute -translate-x-1/2 text-center" : "";
  return (
    <div className={`${pos} transition-opacity ${on ? "" : "opacity-25"}`} style={style}>
      {children}
    </div>
  );
}
