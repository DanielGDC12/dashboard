import type { ReactNode } from "react";
import Link from "next/link";
import { statusLabel, type AreaStatus, type Genero } from "@/lib/territorio/status";

/*
 * Peças base do Território — Figma "02a/02b · Território" e "13 · Componentes".
 * Medidas em px do frame (1366).
 */

const TAG: Record<AreaStatus, string> = {
  liberado: "bg-verde text-white",
  parcial: "bg-limao text-[#3F4A00]",
  fechado: "bg-[#ECECEC] text-[#555555]",
};

/** Etiqueta 24 px, raio 12, 13 SemiBold. */
export function StatusTag({ status, genero }: { status: AreaStatus; genero?: Genero }) {
  return (
    <span className={`inline-flex h-6 items-center rounded-full px-3 text-[13px] font-semibold leading-[18px] whitespace-nowrap ${TAG[status]}`}>
      {statusLabel(status, genero)}
    </span>
  );
}

export function PropriaTag() {
  return (
    <span className="inline-flex h-6 items-center rounded-full bg-[#E6EFF8] px-3 text-[13px] font-semibold leading-[18px] whitespace-nowrap text-[#2F6FA8]">
      Regra própria
    </span>
  );
}

/** Barra de % liberada: trilho #EEE; verde-limão (parcial) ou verde (liberado). */
export function ProgressBar({
  value,
  status,
  className = "h-1.5 w-full",
}: {
  value: number;
  status: AreaStatus;
  className?: string;
}) {
  const fill = status === "liberado" ? "bg-verde" : "bg-[#C1D82B]";
  return (
    <span
      role="progressbar"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={`${value}% liberada`}
      className={`block overflow-hidden rounded-full bg-cinza ${className}`}
    >
      <span className={`block h-full rounded-full ${fill}`} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </span>
  );
}

/** Card de KPI 144 px: rótulo 12 Bold caixa alta, número 34 ExtraBold. */
export function KpiCard({
  label,
  children,
  tone = "default",
}: {
  label: string;
  children: ReactNode;
  tone?: "default" | "atencao" | "regra";
}) {
  const box = {
    default: "border-borda bg-white",
    atencao: "border-[#EADFA3] bg-atencao-claro",
    regra: "border-[#C9DCEF] bg-[#F3F8FC]",
  }[tone];
  const lbl = { default: "text-texto-secundario", atencao: "text-atencao-texto", regra: "text-[#2F6FA8]" }[tone];
  return (
    <div className={`flex min-h-[144px] flex-col rounded-[10px] border px-[18px] pb-4 pt-[17px] ${box}`}>
      <p className={`text-[12px] font-bold uppercase leading-[17.4px] tracking-[0.6px] ${lbl}`}>{label}</p>
      <div className="mt-[8px] flex flex-1 flex-col">{children}</div>
    </div>
  );
}

export function KpiNumber({ children }: { children: ReactNode }) {
  return <p className="text-[34px] font-extrabold leading-10 tracking-[-0.3px] text-grafite">{children}</p>;
}

export function KpiNote({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "verde" | "atencao" }) {
  const c = { muted: "text-texto-secundario", verde: "font-bold text-verde", atencao: "text-atencao-texto" }[tone];
  return <p className={`mt-auto pt-2 text-[13px] leading-[18.9px] ${c}`}>{children}</p>;
}

/** Card branco com título 22 Bold (seção "Estados", "Cidades"…). */
export function SectionCard({
  title,
  subtitle,
  action,
  children,
  id,
}: {
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  id?: string;
}) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-titulo` : undefined} className="scroll-mt-24 rounded-[10px] border border-borda bg-white px-5 pb-2.5 pt-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={id ? `${id}-titulo` : undefined} className="text-[22px] font-bold leading-7 text-grafite">
            {title}
          </h2>
          {subtitle && <p className="mt-0.5 text-[14px] leading-[20.3px] text-texto-secundario">{subtitle}</p>}
        </div>
        {action}
      </div>
      <div className="mt-[18px]">{children}</div>
    </section>
  );
}

export type PillVariant = "primario" | "destaque" | "neutro" | "escuro-outline" | "perigo";

const PILL: Record<PillVariant, string> = {
  primario: "h-11 px-[29px] text-[15px] bg-verde text-white hover:bg-[#00463a]",
  destaque: "h-[34px] px-4 text-[14px] bg-limao text-verde hover:bg-[#c8e01f]",
  neutro: "h-[34px] px-[15px] text-[14px] border border-borda-forte bg-white text-grafite hover:bg-fundo-bloco",
  "escuro-outline": "h-[34px] px-4 text-[14px] border border-grafite bg-white text-grafite hover:bg-fundo-bloco",
  perigo: "h-[34px] px-4 text-[14px] bg-erro text-white hover:bg-[#a50d26]",
};

const PILL_BASE =
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-semibold leading-none whitespace-nowrap transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde";

/** Classes da pílula para <button> próprios (formulários, modais). */
export function pillClass(variant: PillVariant) {
  return `${PILL_BASE} ${PILL[variant]} cursor-pointer disabled:cursor-not-allowed disabled:opacity-60`;
}

export function PillLink({ href, variant, children }: { href: string; variant: PillVariant; children: ReactNode }) {
  return (
    <Link href={href} className={`${PILL_BASE} ${PILL[variant]}`}>
      {children}
    </Link>
  );
}

/**
 * Ação de uma tela que ainda não existe (modal "Adicionar cidade", edição de área,
 * exportação). Mantém o visual do Figma, desabilitada com "Em breve".
 */
export function EmBreveButton({
  variant,
  children,
  muted,
}: {
  variant: PillVariant;
  children: ReactNode;
  muted?: boolean;
}) {
  return (
    <button
      type="button"
      disabled
      title="Em breve"
      className={`${PILL_BASE} ${PILL[variant]} cursor-not-allowed opacity-70 ${muted ? "!text-desabilitado-texto" : ""}`}
    >
      {children}
    </button>
  );
}

/** Título da página (32 Bold) + etiqueta + descrição. */
export function PageHead({
  title,
  tag,
  description,
  action,
}: {
  title: string;
  tag?: ReactNode;
  description: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-cinza pb-5">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[32px] font-bold leading-10 tracking-[-0.3px] text-grafite">{title}</h1>
          {tag}
        </div>
        <p className="mt-[7px] text-[15px] leading-[21.8px] text-texto-secundario">{description}</p>
      </div>
      {action}
    </div>
  );
}

/** Aviso das lacunas DER × layout (frete, cut-off, demanda fora da área). */
export function LacunaNote({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-[10px] border-l-4 border-[#EADFA3] bg-atencao-claro px-4 py-2.5 text-[13px] leading-[18.9px] text-atencao-texto">
      {children}
    </p>
  );
}
