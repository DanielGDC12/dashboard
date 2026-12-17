"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

/**
 * Modal do painel (<dialog> nativo: foco preso, Esc fecha, fundo inerte).
 * Mesmo visual do "11 · Modal — Adicionar cidade": card branco raio 10.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  width = "max-w-[520px]",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  width?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        // Clique no fundo (fora do card) fecha.
        if (e.target === ref.current) onClose();
      }}
      className={`m-auto w-[calc(100%-32px)] ${width} rounded-[10px] bg-white p-0 text-grafite shadow-[0_12px_40px_rgba(0,0,0,0.18)] backdrop:bg-black/40`}
    >
      {open && (
        <div className="px-6 pb-6 pt-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 id={titleId} className="text-[22px] font-bold leading-7">
                {title}
              </h2>
              {description && <p className="mt-1 text-[14px] leading-[20.3px] text-texto-secundario">{description}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="-mr-2 grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-texto-secundario hover:bg-fundo-bloco focus-visible:outline-2 focus-visible:outline-verde"
            >
              <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M3 3l10 10M13 3L3 13" strokeLinecap="round" />
              </svg>
            </button>
          </div>
          <div className="mt-5">{children}</div>
        </div>
      )}
    </dialog>
  );
}

export function FormError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-[8px] border-l-4 border-erro bg-erro-claro px-3 py-2 text-[14px] leading-[20px] text-grafite">
      {children}
    </p>
  );
}
