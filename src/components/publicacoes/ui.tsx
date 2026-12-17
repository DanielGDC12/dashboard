import type { ReactNode } from "react";
import Link from "next/link";
import { diaCurto } from "@/lib/territorio/status";
import type { StatusPub } from "@/lib/publicacoes/data";
import { VoltarIcon } from "./icons";

/*
 * Peças das telas de Publicações — Figma 05/06/07 e "13 · Componentes".
 * Medidas em px do frame (1366).
 */

export const STATUS_PUB: Record<StatusPub, { label: string; dot: string }> = {
  REVISAO: { label: "Em revisão", dot: "bg-limao" },
  ENVIADO: { label: "Processando", dot: "bg-atencao" },
  SUCESSO: { label: "Publicada", dot: "bg-[#0B8043]" },
  ERRO: { label: "Falhou", dot: "bg-erro" },
};

export const DOT = { verde: "bg-[#0B8043]", erro: "bg-erro", atencao: "bg-atencao", azul: "bg-[#2F6FA8]", limao: "bg-limao" } as const;

/** "sb": 26 px, raio 13, fundo #F2F2F2, dot 8 px + texto 13 Bold. */
export function StatusBadge({ dot, children, branco }: { dot: string; children: ReactNode; branco?: boolean }) {
  return (
    <span
      className={`inline-flex h-[26px] items-center gap-[7px] rounded-full px-3 text-[13px] font-bold leading-[18px] whitespace-nowrap text-grafite ${
        branco ? "bg-white" : "bg-[#F2F2F2]"
      }`}
    >
      <span aria-hidden className={`size-2 shrink-0 rounded-full ${dot}`} />
      {children}
    </span>
  );
}

export function StatusPubBadge({ status, children }: { status: StatusPub; children?: ReactNode }) {
  const s = STATUS_PUB[status];
  return <StatusBadge dot={s.dot}>{children ?? s.label}</StatusBadge>;
}

const TAG = {
  limao: "bg-limao text-[#3F4A00]",
  verde: "bg-verde-claro text-verde",
  erro: "bg-[#FDE8EA] text-erro",
  erroForte: "bg-[#FFD0D5] text-erro",
  atencao: "bg-[#FFF3CC] text-atencao-texto",
  solido: "bg-verde text-white",
  outline: "bg-white text-grafite shadow-[inset_0_0_0_1px_#D9D9D9]",
} as const;

/** Etiqueta 24 px, raio 12, 13 SemiBold. */
export function Tag({ tom, children, alto }: { tom: keyof typeof TAG; children: ReactNode; alto?: boolean }) {
  return (
    <span
      className={`inline-flex ${alto ? "h-[26px]" : "h-6"} items-center rounded-full px-3 text-[13px] font-semibold leading-[18px] whitespace-nowrap ${TAG[tom]}`}
    >
      {children}
    </span>
  );
}

/** Card branco com ícone verde + título 18 SemiBold. */
export function Card({
  titulo,
  icone,
  acao,
  subtitulo,
  children,
  className = "",
  id,
}: {
  titulo: string;
  icone?: ReactNode;
  acao?: ReactNode;
  subtitulo?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section
      id={id}
      aria-labelledby={id ? `${id}-titulo` : undefined}
      className={`rounded-[10px] border border-borda bg-white px-6 pb-6 pt-[22px] ${className}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={id ? `${id}-titulo` : undefined} className="flex items-center gap-2 text-[18px] font-semibold leading-6 text-grafite">
            {icone && <span className="text-verde">{icone}</span>}
            {titulo}
          </h2>
          {subtitulo && <p className="mt-0.5 text-[14px] leading-[20.3px] text-texto-secundario">{subtitulo}</p>}
        </div>
        {acao}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** Chip de filtro (fchip) como link: 36 px, raio 18, dot + contador. */
export function ChipLink({
  href,
  ativo,
  label,
  count,
  dot,
}: {
  href: string;
  ativo: boolean;
  label: string;
  count?: number | string;
  dot?: string;
}) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={ativo ? "true" : undefined}
      className={`inline-flex h-9 items-center gap-2 rounded-full border px-4 text-[14px] font-semibold leading-[18.2px] transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde ${
        ativo ? "border-grafite bg-grafite text-white" : "border-[#D6D6D6] bg-white text-grafite hover:border-grafite"
      }`}
    >
      {dot && <span aria-hidden className={`size-[9px] rounded-full ${dot}`} />}
      {label}
      {count !== undefined && <span className="text-[12px] opacity-70">{count}</span>}
    </Link>
  );
}

export function VoltarLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex w-fit items-center gap-2 text-[15px] leading-[21.8px] text-texto-secundario hover:text-grafite focus-visible:outline-2 focus-visible:outline-verde"
    >
      <VoltarIcon />
      {children}
    </Link>
  );
}

/** "Ter, Qui, Sáb" */
export function listaDias(dias: number[]) {
  return dias.length ? [...dias].sort((a, b) => a - b).map(diaCurto).join(", ") : "sem dias";
}

/** ~~Ter~~ → **Qui** */
export function Mudanca({ antes, depois, tom = "verde" }: { antes: ReactNode; depois: ReactNode; tom?: "verde" | "erro" | "grafite" | "azul" }) {
  const cor = { verde: "text-verde", erro: "text-erro", grafite: "text-grafite", azul: "text-[#2F6FA8]" }[tom];
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
      <s className="text-desabilitado-texto">{antes}</s>
      <span aria-hidden>→</span>
      <span className="sr-only">passa a</span>
      <strong className={`font-bold ${cor}`}>{depois}</strong>
    </span>
  );
}

const SP = "America/Sao_Paulo";
const diaFmt = new Intl.DateTimeFormat("en-CA", { timeZone: SP });
const horaFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: SP, hour: "2-digit", minute: "2-digit" });
const ddmm = new Intl.DateTimeFormat("pt-BR", { timeZone: SP, day: "2-digit", month: "2-digit" });

/** "Hoje 10:41" · "Ontem 16:40" · "10/11 09:15" */
export function quando(iso: string | null) {
  if (!iso) return "—";
  const d = new Date(iso);
  const hoje = new Date();
  const ontem = new Date(hoje.getTime() - 86_400_000);
  const dia = diaFmt.format(d);
  const prefixo = dia === diaFmt.format(hoje) ? "Hoje" : dia === diaFmt.format(ontem) ? "Ontem" : ddmm.format(d);
  return `${prefixo} ${horaFmt.format(d)}`;
}

export function hora(iso: string | null) {
  return iso ? horaFmt.format(new Date(iso)) : "—";
}

/** "há 12 min" · "há 3 h" · "há 2 dias" */
export function haQuanto(iso: string) {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  return `há ${d} ${d === 1 ? "dia" : "dias"}`;
}

/** YYYY-MM-DD → "qui, 26/11" */
export function dataCurta(ymd: string | null) {
  if (!ymd) return "—";
  const d = new Date(`${ymd}T12:00:00Z`);
  const sem = new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" }).format(d).replace(".", "");
  return `${sem}, ${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
}

export function ddMM(ymd: string | null) {
  return ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}` : "—";
}

export const FREQUENCIA: Record<string, string> = { SEMANAL: "Semanal", QUINZENAL: "Quinzenal", MENSAL: "Mensal", OUTRA: "Outro plano" };
