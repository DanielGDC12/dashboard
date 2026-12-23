"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { consultarVtexAction, corrigirAction, reenviarAction } from "@/app/(painel)/publicacoes/actions";
import { FormError } from "@/components/usuarios/dialog";

/* Ações da tela 07 · Versão: reprocessar (mesma versão) e corrigir (nova versão). */

export function ReprocessarButton({ publicacaoId, bloco }: { publicacaoId: number; bloco?: boolean }) {
  const router = useRouter();
  const [pendente, start] = useTransition();
  const [erro, setErro] = useState<string | null>(null);
  const cls = bloco
    ? "h-11 w-full border-grafite text-[15px]"
    : "h-[34px] border-borda-forte px-4 text-[14px]";
  return (
    <div className={bloco ? "flex flex-col gap-2" : "flex flex-col items-end gap-1.5"}>
      <button
        type="button"
        disabled={pendente}
        onClick={() =>
          start(async () => {
            setErro(null);
            const r = await reenviarAction(publicacaoId);
            if ("tentativa" in r && r.tentativa > 0) router.refresh();
            else setErro(r.erro ?? "Não foi possível reenviar.");
          })
        }
        className={`inline-flex cursor-pointer items-center justify-center rounded-full border bg-white font-semibold text-grafite transition hover:bg-fundo-bloco focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde disabled:cursor-wait disabled:opacity-60 ${cls}`}
      >
        {pendente ? "Reenviando…" : bloco ? "Reenviar esta versão" : "Reprocessar"}
      </button>
      {erro && (
        <div className={bloco ? "" : "max-w-[260px] text-left"}>
          <FormError>{erro}</FormError>
        </div>
      )}
    </div>
  );
}

export function CorrigirButton({ publicacaoId }: { publicacaoId: number }) {
  const router = useRouter();
  const [pendente, start] = useTransition();
  const [erro, setErro] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        disabled={pendente}
        onClick={() =>
          start(async () => {
            setErro(null);
            const r = await corrigirAction(publicacaoId);
            if (r.ok) router.push("/publicacoes/revisao");
            else setErro(r.erro);
          })
        }
        className="inline-flex h-11 w-full cursor-pointer items-center justify-center rounded-full bg-verde text-[15px] font-semibold text-white transition hover:bg-[#00463a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde disabled:cursor-wait disabled:opacity-60"
      >
        {pendente ? "Criando correção…" : "Corrigir e reenviar em nova versão"}
      </button>
      {erro && <FormError>{erro}</FormError>}
    </div>
  );
}

/** Conferência: consulta na VTEX os CEPs da versão. */
export function ConsultarVtexButton({ publicacaoId, denovo }: { publicacaoId: number; denovo?: boolean }) {
  const router = useRouter();
  const [pendente, start] = useTransition();
  const [erro, setErro] = useState<string | null>(null);
  return (
    <div className="mt-4 flex flex-col items-start gap-2">
      <button
        type="button"
        disabled={pendente}
        onClick={() =>
          start(async () => {
            setErro(null);
            const r = await consultarVtexAction(publicacaoId);
            if (!r.ok) setErro(r.erro);
            router.refresh();
          })
        }
        className="inline-flex h-[34px] cursor-pointer items-center justify-center rounded-full border border-borda-forte bg-white px-4 text-[14px] font-semibold text-grafite transition hover:bg-fundo-bloco focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde disabled:cursor-wait disabled:opacity-60"
      >
        {pendente ? "Começando…" : denovo ? "Consultar de novo" : "Consultar a VTEX"}
      </button>
      {erro && <FormError>{erro}</FormError>}
    </div>
  );
}

/** Recarrega os dados da tela enquanto a consulta à VTEX está em andamento. */
export function AtualizarSozinha({ segundos = 10 }: { segundos?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), segundos * 1000);
    return () => clearInterval(t);
  }, [router, segundos]);
  return null;
}
