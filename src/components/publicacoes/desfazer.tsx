"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { desfazerItemAction } from "@/app/(painel)/publicacoes/actions";

/** 05 · "Desfazer" de um item: volta a área ao publicado e recalcula o impacto. */
export function DesfazerItem({ itemId, nome }: { itemId: number; nome: string }) {
  const router = useRouter();
  const [pendente, start] = useTransition();
  const [erro, setErro] = useState<string | null>(null);
  return (
    <span className="flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={pendente}
        aria-label={`Desfazer a alteração em ${nome}`}
        onClick={() =>
          start(async () => {
            setErro(null);
            const r = await desfazerItemAction(itemId);
            if (!r.ok) return setErro(r.erro);
            if (r.rascunhoVazio) router.push("/publicacoes/revisao");
            router.refresh();
          })
        }
        className="cursor-pointer text-[14px] leading-[20.3px] text-verde underline underline-offset-2 hover:decoration-2 disabled:cursor-wait disabled:text-desabilitado-texto"
      >
        {pendente ? "Desfazendo…" : "Desfazer"}
      </button>
      {erro && (
        <span role="alert" className="max-w-[220px] text-right text-[12.5px] leading-[1.4] text-erro">
          {erro}
        </span>
      )}
    </span>
  );
}
