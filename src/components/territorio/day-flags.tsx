import { DIAS, diaNome } from "@/lib/territorio/status";
import { CheckIcon } from "./icons";

/**
 * Flags de dia da semana (13 · Componentes): ligado = verde com ✓, regra própria
 * = azul, desligado = outline cinza. `compact` é a versão das tabelas; com
 * `soLigados`, ela mostra só os dias com entrega (02c e 03).
 */
export function DayFlags({
  dias,
  propria = false,
  compact = false,
  soLigados = false,
  apagado = false,
}: {
  dias: number[];
  propria?: boolean;
  compact?: boolean;
  soLigados?: boolean;
  /** área fechada: mostra os dias cadastrados em cinza */
  apagado?: boolean;
}) {
  const on = new Set(dias);
  const label =
    dias.length === 0 ? "Sem dias de entrega" : `Entrega ${dias.map(diaNome).join(", ")}${propria ? " (regra própria)" : ""}`;

  if (soLigados && dias.length === 0) {
    return (
      <span className="text-[#9A9A9A]">
        <span aria-hidden>—</span>
        <span className="sr-only">{label}</span>
      </span>
    );
  }

  return (
    <ul aria-label={label} className={`flex ${compact ? "gap-1" : "flex-wrap gap-2"}`}>
      {DIAS.filter((d) => !soLigados || on.has(d.n)).map((d) => {
        const ligado = on.has(d.n);
        const cor = !ligado
          ? "border border-[#D6D6D6] bg-white text-[#8A8A8A]"
          : apagado
            ? "bg-[#ECECEC] text-[#555555]"
            : propria
              ? "bg-[#2F6FA8] text-white"
              : "bg-verde text-white";
        return (
          <li
            key={d.n}
            aria-hidden
            className={`inline-flex items-center justify-center rounded-full font-semibold ${
              soLigados ? "h-6 gap-1 px-2.5 text-[12px]" : compact ? "h-6 w-[34px] text-[12px]" : "h-9 gap-1.5 px-3.5 text-[14px]"
            } ${cor}`}
          >
            {ligado && (soLigados ? !apagado : !compact) && <CheckIcon />}
            {d.curto}
          </li>
        );
      })}
    </ul>
  );
}
