"use client";

import { useEffect } from "react";

/** Figma "12 · Estados › erro": falha ao carregar uma tela do painel. */
export default function PainelError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="w-full px-5 py-8 lg:px-8">
      <div role="alert" className="max-w-[640px] rounded-[10px] border-l-4 border-erro bg-erro-claro px-5 py-4">
        <h1 className="text-[18px] font-semibold text-grafite">Não deu para carregar esta tela</h1>
        <p className="mt-1 text-[14px] leading-[1.45] text-grafite">
          Os dados do banco não responderam. Se as tabelas do painel ainda não foram criadas no Supabase, rode
          a migration e o seed (veja supabase/seeds/README.md).
        </p>
        <button
          type="button"
          onClick={() => retry()}
          className="mt-3 inline-flex h-[34px] cursor-pointer items-center rounded-full border border-erro bg-white px-4 text-[14px] font-semibold text-erro hover:bg-erro-claro"
        >
          Tentar de novo
        </button>
      </div>
    </main>
  );
}
