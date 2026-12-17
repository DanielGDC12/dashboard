/*
 * Painel × VTEX: selos de "tem entrega na VTEX" (CEP nas tabelas de frete exportadas).
 * Texto + ícone, não só cor.
 */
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

/** Célula da tabela de ruas: VTEX com/sem entrega; em amarelo quando diverge do painel. */
export function VtexCelula({ vtex, liberada }: { vtex: boolean; liberada: boolean }) {
  const diverge = vtex !== liberada;
  return (
    <span
      title={
        diverge
          ? liberada
            ? "Liberada no painel, mas o CEP não está nas tabelas de frete da VTEX"
            : "Fechada no painel, mas o CEP tem entrega na VTEX"
          : undefined
      }
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${
        diverge ? "bg-atencao-claro text-atencao-texto ring-1 ring-atencao" : vtex ? "bg-verde-claro text-verde" : "bg-cinza text-texto-secundario"
      }`}
    >
      <span aria-hidden>{diverge ? "!" : vtex ? "✓" : "–"}</span>
      {vtex ? "Com entrega" : "Sem entrega"}
    </span>
  );
}
