"use client";

import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import type { ConsultaCep } from "@/lib/mapa/ceps";
import { buscarTerritorioAction, consultarCepAction, type EscopoBusca } from "@/app/(painel)/territorio/actions";
import { searchKey } from "@/lib/territorio/status";
import { SearchIcon } from "./icons";
import { useMapaFoco } from "./mapa-foco";
import { VtexTag } from "./vtex";

export type BuscaItem = {
  /** nome exibido */
  label: string;
  /** "Bairro · São Paulo — SP" */
  contexto: string;
  href: string;
};

/** Item da lista: área do Território (navega) ou consulta de CEP (foca o mapa). */
type Resultado = (BuscaItem & { tipo: "area" }) | { tipo: "cep"; consulta: ConsultaCep };

/**
 * Busca do mapa: input pílula #EEE, 46 px, lupa à direita. Procura no banco
 * (estado, cidade, bairro, rua ou CEP) dentro do escopo da página; CEP com 8
 * dígitos também consulta a VTEX.
 */
export function Busca({ escopo, placeholder }: { escopo: EscopoBusca; placeholder: string }) {
  const router = useRouter();
  const listId = useId();
  const [q, setQ] = useState("");
  const [ativo, setAtivo] = useState(0);
  const [aberto, setAberto] = useState(false);
  const mapaFoco = useMapaFoco();
  const [consulta, setConsulta] = useState<{ cep: string; r: ConsultaCep | null } | null>(null);

  const [achados, setAchados] = useState<{ termo: string; itens: BuscaItem[] } | null>(null);

  const termo = searchKey(q.trim());
  const digitos = q.replace(/\D/g, "");
  const ehCep = digitos.length === 8 && /^[\d\s.-]+$/.test(q.trim());

  // CEP completo: pergunta ao servidor (VTEX + posição)
  useEffect(() => {
    if (!ehCep) return;
    let vivo = true;
    const t = setTimeout(() => {
      consultarCepAction(digitos)
        .then((r) => vivo && setConsulta({ cep: digitos, r }))
        .catch(() => vivo && setConsulta({ cep: digitos, r: null }));
    }, 200);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [ehCep, digitos]);

  // Áreas: pergunta ao servidor (com espera curta entre as teclas)
  const escopoKey = JSON.stringify(escopo);
  useEffect(() => {
    if (termo.length < 2) return;
    let vivo = true;
    const t = setTimeout(() => {
      buscarTerritorioAction(termo, JSON.parse(escopoKey) as EscopoBusca)
        .then((itens) => vivo && setAchados({ termo, itens }))
        .catch(() => vivo && setAchados({ termo, itens: [] }));
    }, 220);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [termo, escopoKey]);

  const areas: Resultado[] =
    termo.length >= 2 && achados?.termo === termo ? achados.itens.slice(0, 10).map((i) => ({ ...i, tipo: "area" as const })) : [];
  const buscandoAreas = termo.length >= 2 && achados?.termo !== termo;
  const consultaAtual = ehCep && consulta?.cep === digitos ? consulta.r : null;
  const resultados: Resultado[] = consultaAtual ? [{ tipo: "cep", consulta: consultaAtual }, ...areas] : areas;
  const consultando = (ehCep && consulta?.cep !== digitos) || (buscandoAreas && !resultados.length);

  function escolher(r: Resultado) {
    if (r.tipo === "area") {
      setAberto(false);
      setQ("");
      router.push(r.href);
    } else if (mapaFoco) {
      setAberto(false);
      mapaFoco.setFoco(r.consulta);
    }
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
            escolher(resultados[ativo]);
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
          {consultando && <li className="px-4 py-3 text-[14px] text-texto-secundario">{ehCep ? "Consultando CEP…" : "Buscando…"}</li>}
          {!consultando && resultados.length === 0 && (
            <li className="px-4 py-3 text-[14px] text-texto-secundario">Nada encontrado.</li>
          )}
          {resultados.map((r, i) =>
            r.tipo === "cep" ? (
              <li
                key={`cep-${r.consulta.cep}`}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === ativo}
                onMouseDown={(e) => {
                  e.preventDefault();
                  escolher(r);
                }}
                onMouseEnter={() => setAtivo(i)}
                className={`flex items-center justify-between gap-4 border-b border-borda px-4 py-2.5 ${
                  mapaFoco ? "cursor-pointer" : ""
                } ${i === ativo ? "bg-limao-claro" : ""}`}
              >
                <span className="flex min-w-0 flex-col">
                  <span className="font-mono text-[15px] font-semibold text-grafite">CEP {r.consulta.formatado}</span>
                  <span className="truncate text-[13px] text-texto-secundario">
                    {r.consulta.municipio ?? "Fora da área do mapa"}
                    {r.consulta.vtex.tabelas.length > 0 && ` · tabela ${r.consulta.vtex.tabelas.join(", ")}`}
                    {mapaFoco && r.consulta.limites && " · ver no mapa"}
                  </span>
                </span>
                <VtexTag entrega={r.consulta.vtex.temEntrega} />
              </li>
            ) : (
              <li
                key={r.href + r.label}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === ativo}
                onMouseDown={(e) => {
                  e.preventDefault();
                  escolher(r);
                }}
                onMouseEnter={() => setAtivo(i)}
                className={`flex cursor-pointer items-baseline justify-between gap-4 px-4 py-2.5 ${i === ativo ? "bg-limao-claro" : ""}`}
              >
                <span className="truncate text-[15px] font-semibold text-grafite">{r.label}</span>
                <span className="shrink-0 text-[13px] text-texto-secundario">{r.contexto}</span>
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}

