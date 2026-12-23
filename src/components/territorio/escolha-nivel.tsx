"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { searchKey, type AreaStatus } from "@/lib/territorio/status";

/** Área que pode ser aberta pelo seletor de nível. */
export type Opcao = { nome: string; href: string; status: AreaStatus };

const DOT: Record<AreaStatus, string> = {
  liberado: "bg-verde",
  parcial: "bg-[#C1D82B]",
  fechado: "bg-[#A8ADB0]",
};

/** A partir daqui a lista ganha um campo para filtrar pelo nome. */
const COM_FILTRO = 10;
const LARGURA = 280;

/**
 * Card do seletor de nível que abre a lista de áreas; escolher uma leva à página
 * dela. Usa popover nativo: fecha com Esc ou clique fora e não é cortado pela
 * rolagem horizontal dos cards no celular.
 */
export function EscolhaNivel({
  rotulo,
  opcoes,
  atual,
  className,
  children,
}: {
  /** "Estado", "Cidade", "Bairro" */
  rotulo: string;
  opcoes: Opcao[];
  /** href da área aberta agora */
  atual?: string;
  className: string;
  children: ReactNode;
}) {
  const id = useId();
  const router = useRouter();
  const botao = useRef<HTMLButtonElement>(null);
  const lista = useRef<HTMLDivElement>(null);
  const [aberto, setAberto] = useState(false);
  const [filtro, setFiltro] = useState("");

  const chave = searchKey(filtro.trim());
  const visiveis = chave ? opcoes.filter((o) => searchKey(o.nome).includes(chave)) : opcoes;

  function posicionar() {
    if (!botao.current || !lista.current) return;
    const r = botao.current.getBoundingClientRect();
    const maxLeft = document.documentElement.clientWidth - LARGURA - 12;
    lista.current.style.left = `${Math.max(12, Math.min(r.left, maxLeft)) + window.scrollX}px`;
    lista.current.style.top = `${r.bottom + 6 + window.scrollY}px`;
  }

  return (
    <>
      <button
        ref={botao}
        type="button"
        popoverTarget={id}
        aria-current={atual ? "page" : undefined}
        className={`group cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde ${className}`}
      >
        {children}
      </button>
      <div
        ref={lista}
        id={id}
        popover="auto"
        role="group"
        aria-label={`Escolher ${rotulo.toLowerCase()}`}
        onBeforeToggle={(e) => {
          if (e.newState === "open") posicionar();
        }}
        onToggle={(e) => {
          setAberto(e.newState === "open");
          if (e.newState !== "open") setFiltro("");
        }}
        style={{ width: LARGURA }}
        className="absolute inset-auto m-0 rounded-[10px] border border-borda bg-white p-0 text-grafite shadow-[0_8px_24px_rgba(0,0,0,0.12)]"
      >
        {aberto && (
          <>
            {opcoes.length > COM_FILTRO && (
              <div className="border-b border-cinza p-2.5">
                <input
                  type="text"
                  autoFocus
                  autoComplete="off"
                  aria-label={`Filtrar ${rotulo.toLowerCase()} pelo nome`}
                  placeholder="Filtrar pelo nome"
                  value={filtro}
                  onChange={(e) => setFiltro(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" || !chave || !visiveis.length) return;
                    e.preventDefault();
                    lista.current?.hidePopover();
                    router.push(visiveis[0].href);
                  }}
                  className="h-10 w-full rounded-full bg-cinza px-4 text-[15px] outline-none placeholder:text-desabilitado-texto focus-visible:ring-2 focus-visible:ring-verde"
                />
              </div>
            )}
            <ul className="max-h-80 overflow-auto py-1.5">
              {visiveis.map((o) => (
                <li key={o.href}>
                  <Link
                    href={o.href}
                    prefetch={false}
                    aria-current={o.href === atual ? "true" : undefined}
                    onClick={() => lista.current?.hidePopover()}
                    className={`flex items-center justify-between gap-4 px-4 py-2 text-[15px] hover:bg-fundo-bloco focus-visible:bg-fundo-bloco focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-verde ${
                      o.href === atual ? "font-bold" : o.status === "fechado" ? "text-desabilitado-texto" : ""
                    }`}
                  >
                    <span>
                      {o.nome}
                      {o.status === "fechado" && <span className="sr-only"> (sem entrega)</span>}
                    </span>
                    <span aria-hidden className={`size-2 shrink-0 rounded-full ${DOT[o.status]}`} />
                  </Link>
                </li>
              ))}
              {!visiveis.length && <li className="px-4 py-3 text-[14px] text-texto-secundario">Nenhum nome com esse texto.</li>}
            </ul>
          </>
        )}
      </div>
    </>
  );
}
