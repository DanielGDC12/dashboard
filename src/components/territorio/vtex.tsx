/*
 * Painel × VTEX: selos de entrega na VTEX (CEP nas tabelas de frete exportadas).
 * Texto + ícone, não só cor.
 */
import { DIVERGENCIA_TEXTO, divergenciaVtex } from "@/lib/territorio/comparacao";
import { diaCurto } from "@/lib/territorio/status";

/** Selo "Com/Sem entrega na VTEX" (texto + ícone, não só cor). */
export function VtexTag({ entrega }: { entrega: boolean }) {
  return entrega ? (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-verde-claro px-2.5 py-0.5 text-[12px] font-semibold text-verde">
      <span aria-hidden>✓</span> Com entrega na VTEX
    </span>
  ) : (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-cinza px-2.5 py-0.5 text-[12px] font-semibold text-texto-secundario">
      <span aria-hidden>–</span> Sem entrega na VTEX
    </span>
  );
}

/**
 * Célula da tabela de ruas: os dias de entrega do CEP na VTEX. Em amarelo quando
 * não são os mesmos do painel.
 */
export function VtexCelula({ liberada, dias, vtexDias }: { liberada: boolean; dias: number[]; vtexDias: number[] }) {
  const divergencia = divergenciaVtex({ liberada, dias, vtexDias });
  const entrega = vtexDias.length > 0;
  return (
    <span
      title={divergencia ? DIVERGENCIA_TEXTO[divergencia] : undefined}
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${
        divergencia
          ? "bg-atencao-claro text-atencao-texto ring-1 ring-atencao"
          : entrega
            ? "bg-verde-claro text-verde"
            : "bg-cinza text-texto-secundario"
      }`}
    >
      <span aria-hidden>{divergencia ? "!" : entrega ? "✓" : "–"}</span>
      {entrega ? vtexDias.map(diaCurto).join(", ") : "Sem entrega"}
      {divergencia && <span className="sr-only">. {DIVERGENCIA_TEXTO[divergencia]}</span>}
    </span>
  );
}
