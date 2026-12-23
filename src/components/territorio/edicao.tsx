"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { salvarEdicaoAction, simularEdicaoAction, type EdicaoInput } from "@/app/(painel)/territorio/actions";
import { DIAS, plural } from "@/lib/territorio/status";
import { FormError } from "@/components/usuarios/dialog";
import { CheckIcon } from "./icons";

/* Peças comuns às gavetas de edição do bairro (editar-area) e da cidade (editar-cidade). */

export const ordenar = (d: number[]) => [...new Set(d)].sort((a, b) => a - b);
export const iguais = (a: number[], b: number[]) => ordenar(a).join() === ordenar(b).join();

type Previa = Extract<Awaited<ReturnType<typeof simularEdicaoAction>>, { ok: true }>;

/** Prévia de impacto (com espera de 450 ms) e "Salvar no rascunho" de uma lista de áreas alteradas. */
export function useEdicao({ area, desejos, fecharHref }: EdicaoInput & { fecharHref: string }) {
  const router = useRouter();
  const [erro, setErro] = useState<string | null>(null);
  const [previa, setPrevia] = useState<{ chave: string; r: Previa | null } | null>(null);
  const [salvando, startSalvar] = useTransition();
  const sujo = desejos.length > 0;
  const chave = JSON.stringify({ area, desejos });

  useEffect(() => {
    if (!sujo) return;
    let vivo = true;
    const t = setTimeout(async () => {
      const r = await simularEdicaoAction(JSON.parse(chave) as EdicaoInput);
      if (vivo) setPrevia({ chave, r: r.ok ? r : null });
    }, 450);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [chave, sujo]);

  const salvar = () =>
    startSalvar(async () => {
      setErro(null);
      const r = await salvarEdicaoAction({ area, desejos });
      if (!r.ok) return setErro(r.erro);
      router.push(fecharHref, { scroll: false });
      router.refresh();
    });

  return { alteradas: desejos.length, previa: previa?.chave === chave ? previa.r : undefined, erro, setErro, salvando, salvar };
}

/** Gaveta lateral: cabeçalho, miolo com rolagem e rodapé. Fecha com Esc ou clique fora. */
export function Gaveta({
  rotulo,
  nome,
  tag,
  descricao,
  fecharHref,
  rodape,
  children,
}: {
  rotulo: string;
  nome: string;
  tag: ReactNode;
  descricao: ReactNode;
  fecharHref: string;
  rodape: ReactNode;
  children: ReactNode;
}) {
  const router = useRouter();
  const fecharRef = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    fecharRef.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && router.push(fecharHref, { scroll: false });
    window.addEventListener("keydown", esc);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", esc);
      document.body.style.overflow = overflow;
    };
  }, [router, fecharHref]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <Link href={fecharHref} scroll={false} aria-label="Fechar edição" tabIndex={-1} className="absolute inset-0 bg-black/40" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="editar-area-titulo"
        className="relative flex h-full w-full max-w-[540px] flex-col bg-white shadow-[-8px_0_24px_rgba(0,0,0,0.12)]"
      >
        <div className="flex items-start justify-between gap-4 border-b border-cinza px-7 pb-5 pt-6">
          <div className="min-w-0">
            <p className="text-[15px] font-semibold text-verde">{rotulo}</p>
            <div className="mt-1 flex flex-wrap items-center gap-2.5">
              <h2 id="editar-area-titulo" className="text-[22px] font-bold leading-7 text-grafite">
                {nome}
              </h2>
              {tag}
            </div>
            <p className="mt-1.5 text-[13.5px] text-texto-secundario">{descricao}</p>
          </div>
          <Link
            ref={fecharRef}
            href={fecharHref}
            scroll={false}
            aria-label="Fechar"
            className="grid size-10 shrink-0 place-items-center rounded-full bg-[#F2F2F2] text-grafite transition hover:bg-cinza focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde"
          >
            <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
              <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
            </svg>
          </Link>
        </div>
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-7 py-5">{children}</div>
        <div className="border-t border-cinza px-7 py-4">{rodape}</div>
      </aside>
    </div>
  );
}

export function RodapeEdicao({
  fecharHref,
  edicao,
  onde,
}: {
  fecharHref: string;
  edicao: ReturnType<typeof useEdicao>;
  /** "neste bairro", "nesta cidade" */
  onde: string;
}) {
  const { alteradas, previa, erro, salvando, salvar } = edicao;
  return (
    <>
      {erro && (
        <div className="mb-3">
          <FormError>{erro}</FormError>
        </div>
      )}
      {alteradas > 0 && (
        <p role="status" className="mb-3 text-[13.5px] leading-[1.45] text-grafite">
          <strong className="font-bold">{plural(alteradas, "área alterada", "áreas alteradas")}</strong>
          {previa ? (
            <>
              {" · "}
              {previa.impactoArea.total
                ? `${plural(previa.impactoArea.total, "assinante impactado", "assinantes impactados")} ${onde} (${[
                    previa.impactoArea.MUDA_DIA && plural(previa.impactoArea.MUDA_DIA, "muda de dia", "mudam de dia"),
                    previa.impactoArea.PULA && plural(previa.impactoArea.PULA, "perde entrega", "perdem entrega"),
                    previa.impactoArea.DUPLICA && plural(previa.impactoArea.DUPLICA, "entrega dupla", "entregas duplas"),
                  ]
                    .filter(Boolean)
                    .join(", ")})`
                : `sem impacto em assinantes ${onde}`}
              <span className="text-texto-secundario">
                {" "}
                · rascunho: {plural(previa.itensTotal, "alteração", "alterações")},{" "}
                {plural(previa.impactoTotal.total, "assinante", "assinantes")}
              </span>
            </>
          ) : (
            <span className="text-texto-secundario">
              {previa === null ? " · não foi possível calcular o impacto" : " · calculando impacto…"}
            </span>
          )}
        </p>
      )}
      <div className="flex items-center justify-between gap-4">
        <p className="max-w-[180px] text-[12.5px] leading-[1.5] text-texto-secundario">
          Tudo entra como pendente. Nada vai para a loja antes da revisão.
        </p>
        <div className="flex gap-2.5">
          <Link href={fecharHref} scroll={false} className={botao("neutro-grande")}>
            Cancelar
          </Link>
          <button type="button" onClick={salvar} disabled={!alteradas || salvando} className={botao("escuro-grande")}>
            {salvando ? "Salvando…" : "Salvar no rascunho"}
          </button>
        </div>
      </div>
    </>
  );
}

// -----------------------------------------------------------------------------
export function DiaPicker({
  dias,
  visiveis,
  onChange,
  rotulo,
  className = "",
}: {
  dias: number[];
  visiveis: readonly (typeof DIAS)[number][];
  onChange: (dias: number[]) => void;
  rotulo: string;
  className?: string;
}) {
  const on = new Set(dias);
  return (
    <div role="group" aria-label={rotulo} className={`flex flex-wrap gap-1.5 ${className}`}>
      {visiveis.map((d) => {
        const ligado = on.has(d.n);
        return (
          <button
            key={d.n}
            type="button"
            aria-pressed={ligado}
            aria-label={d.nome}
            onClick={() => onChange(ordenar(ligado ? dias.filter((x) => x !== d.n) : [...dias, d.n]))}
            className={`inline-flex h-8 items-center gap-1 rounded-full px-3 text-[13px] font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde ${
              ligado ? "bg-verde text-white" : "border border-[#D6D6D6] bg-white text-grafite hover:bg-fundo-bloco"
            }`}
          >
            {ligado && <CheckIcon />}
            {d.curto}
          </button>
        );
      })}
    </div>
  );
}

export function Caixa({ marcada, parcial, onChange, rotulo }: { marcada: boolean; parcial?: boolean; onChange: () => void; rotulo: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = !!parcial;
  }, [parcial]);
  return (
    <span className="relative inline-grid size-5 place-items-center">
      <input
        ref={ref}
        type="checkbox"
        checked={marcada}
        onChange={onChange}
        aria-label={rotulo}
        className="peer size-5 cursor-pointer appearance-none rounded-[4px] border-2 border-[#9A9A9A] bg-white checked:border-verde checked:bg-verde indeterminate:border-verde indeterminate:bg-verde focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde"
      />
      <span aria-hidden className="pointer-events-none absolute text-white">
        {parcial ? <span className="block h-0.5 w-2.5 rounded bg-white" /> : marcada ? <CheckIcon /> : null}
      </span>
    </span>
  );
}

export function botao(v: "verde" | "verde-outline" | "perigo" | "perigo-outline" | "neutro" | "neutro-grande" | "escuro-grande") {
  const base =
    "inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full font-semibold whitespace-nowrap transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde disabled:cursor-not-allowed disabled:opacity-50";
  return `${base} ${
    {
      verde: "h-[34px] px-4 text-[14px] bg-verde text-white hover:bg-[#00463a]",
      "verde-outline": "h-[34px] px-4 text-[14px] border border-verde bg-white text-verde hover:bg-verde-claro",
      perigo: "h-[38px] px-4 text-[14px] bg-erro text-white hover:bg-[#a50d26]",
      "perigo-outline": "h-[34px] px-4 text-[14px] border border-erro bg-white text-erro hover:bg-erro-claro",
      neutro: "h-[34px] px-4 text-[14px] border border-borda-forte bg-white text-grafite hover:bg-fundo-bloco",
      "neutro-grande": "h-11 px-7 text-[15px] border border-borda-forte bg-white text-grafite hover:bg-fundo-bloco",
      "escuro-grande": "h-11 px-7 text-[15px] bg-grafite text-white hover:bg-black",
    }[v]
  }`;
}
