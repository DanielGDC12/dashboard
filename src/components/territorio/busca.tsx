"use client";

import { useId, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { searchKey } from "@/lib/territorio/status";
import { SearchIcon } from "./icons";

export type BuscaItem = {
  /** nome exibido */
  label: string;
  /** "Bairro · São Paulo — SP" */
  contexto: string;
  href: string;
  /** texto extra que também casa na busca (ex.: CEP só com dígitos) */
  extra?: string;
};

/** Busca do mapa: input pílula #EEE, 46 px, lupa à direita. */
export function Busca({ itens, placeholder }: { itens: BuscaItem[]; placeholder: string }) {
  const router = useRouter();
  const listId = useId();
  const [q, setQ] = useState("");
  const [ativo, setAtivo] = useState(0);
  const [aberto, setAberto] = useState(false);

  const indexados = useMemo(
    () => itens.map((i) => ({ ...i, key: searchKey(`${i.label} ${i.extra ?? ""}`) })),
    [itens],
  );

  const termo = searchKey(q.trim());
  const digitos = q.replace(/\D/g, "");
  const resultados = termo
    ? indexados
        .filter((i) => i.key.includes(termo) || (digitos.length >= 3 && i.key.includes(digitos)))
        .slice(0, 8)
    : [];

  function ir(href: string) {
    setAberto(false);
    setQ("");
    router.push(href);
  }

  return (
    <div className="relative min-w-0 flex-1">
      <label htmlFor={`${listId}-input`} className="sr-only">
        {placeholder}
      </label>
      <input
        id={`${listId}-input`}
        type="search"
        role="combobox"
        aria-expanded={aberto && resultados.length > 0}
        aria-controls={listId}
        aria-activedescendant={resultados[ativo] ? `${listId}-${ativo}` : undefined}
        autoComplete="off"
        value={q}
        placeholder={placeholder}
        onChange={(e) => {
          setQ(e.target.value);
          setAtivo(0);
          setAberto(true);
        }}
        onFocus={() => setAberto(true)}
        onBlur={() => setTimeout(() => setAberto(false), 120)}
        onKeyDown={(e) => {
          if (!resultados.length) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setAtivo((a) => (a + 1) % resultados.length);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setAtivo((a) => (a - 1 + resultados.length) % resultados.length);
          } else if (e.key === "Enter") {
            e.preventDefault();
            ir(resultados[ativo].href);
          } else if (e.key === "Escape") {
            setAberto(false);
          }
        }}
        className="h-[46px] w-full rounded-full bg-cinza pl-5 pr-12 text-[15px] text-grafite outline-none placeholder:text-desabilitado-texto focus-visible:ring-2 focus-visible:ring-verde [&::-webkit-search-cancel-button]:hidden"
      />
      <SearchIcon className="pointer-events-none absolute right-[18px] top-[13px] size-5 text-grafite" />

      {aberto && termo && (
        <ul
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-[52px] z-30 max-h-80 overflow-auto rounded-[10px] border border-borda bg-white py-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.12)]"
        >
          {resultados.length === 0 && <li className="px-4 py-3 text-[14px] text-texto-secundario">Nada encontrado.</li>}
          {resultados.map((r, i) => (
            <li
              key={r.href + r.label}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === ativo}
              onMouseDown={(e) => {
                e.preventDefault();
                ir(r.href);
              }}
              onMouseEnter={() => setAtivo(i)}
              className={`flex cursor-pointer items-baseline justify-between gap-4 px-4 py-2.5 ${i === ativo ? "bg-limao-claro" : ""}`}
            >
              <span className="truncate text-[15px] font-semibold text-grafite">{r.label}</span>
              <span className="shrink-0 text-[13px] text-texto-secundario">{r.contexto}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
