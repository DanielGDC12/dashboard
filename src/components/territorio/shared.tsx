import type { ReactNode } from "react";
import Link from "next/link";
import type { BairroNode, CidadeNode, EstadoNode, Territorio } from "@/lib/territorio/data";
import { formatCep, type AreaStatus } from "@/lib/territorio/status";
import type { BuscaItem } from "./busca";
import { Busca } from "./busca";
import type { ChipOpcao, FiltroKey } from "./filtro";
import type { Nivel } from "./level-bar";
import { ProgressBar } from "./ui";

/** Área de conteúdo (ct): 32 px de respiro no desktop, 1062 px úteis no frame. */
export function TerritorioMain({ children }: { children: ReactNode }) {
  return <main className="flex w-full flex-col gap-[22px] px-5 pb-12 pt-6 lg:px-8 lg:pt-8">{children}</main>;
}

/** Faixa da busca colada embaixo do mapa (Figma "mapsearch", 72 px). */
export function MapaBusca({ itens, placeholder, dica }: { itens: BuscaItem[]; placeholder: string; dica: string }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-b-[10px] border border-borda bg-white p-3">
      <Busca itens={itens} placeholder={placeholder} />
      <p className="hidden text-[13px] leading-[18.9px] text-texto-secundario md:block">{dica}</p>
    </div>
  );
}

export function chipOpcoes(
  statuses: AreaStatus[],
  rotulos: { todos: string; liberado: string; parcial?: string; fechado: string },
  extra?: { key: FiltroKey; label: string; count: number },
): ChipOpcao[] {
  const count = (s: AreaStatus) => statuses.filter((x) => x === s).length;
  const out: ChipOpcao[] = [
    { key: "todos", label: rotulos.todos, count: statuses.length },
    { key: "liberado", label: rotulos.liberado, count: count("liberado") },
  ];
  if (rotulos.parcial) out.push({ key: "parcial", label: rotulos.parcial, count: count("parcial") });
  out.push({ key: "fechado", label: rotulos.fechado, count: count("fechado") });
  if (extra) out.push(extra);
  return out;
}

/** Célula "% LIBERADA": barra + número; área fechada = "—". */
export function PctCell({ pct, status }: { pct: number; status: AreaStatus }) {
  if (status === "fechado") return <span className="text-[#9A9A9A]">—</span>;
  return (
    <span className="flex items-center gap-[10px]">
      <ProgressBar value={pct} status={status} className="h-1.5 w-[114px]" />
      <strong className="font-bold text-grafite">{pct}%</strong>
    </span>
  );
}

/** Nome sublinhado verde (ou cinza se fechado) que leva ao nível de baixo. */
export function NomeLink({ href, nome, fechado }: { href: string; nome: string; fechado?: boolean }) {
  return (
    <Link
      href={href}
      className={`text-[15px] leading-[21.8px] underline underline-offset-2 hover:decoration-2 ${fechado ? "text-desabilitado-texto" : "text-verde"}`}
    >
      {nome}
    </Link>
  );
}

export function Num({ n, muted }: { n: string | number; muted?: boolean }) {
  return <span className={muted ? "text-[#9A9A9A]" : "text-grafite"}>{n}</span>;
}

// ---------------------------------------------------------------------------
// Níveis do seletor
// ---------------------------------------------------------------------------
export function nivelBrasil(t: Territorio): Nivel {
  return { rotulo: "País", nome: "Brasil", href: "/", pct: t.brasil.pct, status: t.brasil.status };
}

export function nivelEstado(t: Territorio, e: EstadoNode): Nivel {
  return {
    rotulo: "Estado",
    nome: `${e.nome} · ${e.sigla}`,
    href: e.href,
    pct: e.pct,
    status: e.status,
    irmaos: t.estados.map((x) => ({ nome: `${x.nome} · ${x.sigla}`, href: x.href, status: x.status })),
  };
}

export function nivelCidade(e: EstadoNode, c: CidadeNode): Nivel {
  return {
    rotulo: "Cidade",
    nome: c.nome,
    href: c.href,
    pct: c.pct,
    status: c.status,
    irmaos: e.cidades.map((x) => ({ nome: x.nome, href: x.href, status: x.status })),
  };
}

export function nivelBairro(c: CidadeNode, b: BairroNode): Nivel {
  return {
    rotulo: "Bairro",
    nome: b.nome,
    href: b.href,
    pct: b.pct,
    status: b.status,
    irmaos: c.bairros.map((x) => ({ nome: x.nome, href: x.href, status: x.status })),
  };
}

// ---------------------------------------------------------------------------
// Índice da busca
// ---------------------------------------------------------------------------
export function buscaRuas(b: BairroNode, c: CidadeNode): BuscaItem[] {
  return b.ruas.map((r) => ({
    label: r.logradouro,
    contexto: `${formatCep(r.cep)} · ${b.nome}, ${c.nome}`,
    href: `${b.href}#rua-${r.id}`,
    extra: r.cep,
  }));
}

export function buscaCidade(c: CidadeNode): BuscaItem[] {
  return c.bairros.flatMap((b) => [
    { label: b.nome, contexto: `Bairro · ${c.nome} — ${c.uf}`, href: b.href },
    ...buscaRuas(b, c),
  ]);
}

export function buscaEstado(e: EstadoNode): BuscaItem[] {
  return e.cidades.flatMap((c) => [{ label: c.nome, contexto: `Cidade · ${e.sigla}`, href: c.href }, ...buscaCidade(c)]);
}

export function buscaBrasil(t: Territorio): BuscaItem[] {
  return t.estados.flatMap((e) => [{ label: e.nome, contexto: `Estado · ${e.sigla}`, href: e.href, extra: e.sigla }, ...buscaEstado(e)]);
}

// ---------------------------------------------------------------------------
// Esqueleto (Figma "12 · Estados › carregando")
// ---------------------------------------------------------------------------
export function TerritorioSkeleton() {
  const bloco = "rounded-[10px] bg-cinza/70 animate-pulse";
  return (
    <div aria-busy aria-label="Carregando território" className="flex flex-col gap-[22px]">
      <div className="flex gap-2">
        <div className={`${bloco} h-[86px] w-[148px]`} />
        <div className={`${bloco} h-[86px] w-[191px]`} />
      </div>
      <div className={`${bloco} h-[70px] w-full max-w-[520px]`} />
      <div className="grid grid-cols-1 gap-[14px] sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`${bloco} h-[144px]`} />
        ))}
      </div>
      <div className={`${bloco} h-[480px]`} />
    </div>
  );
}

export function KpiGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-[14px] sm:grid-cols-2 xl:grid-cols-4">{children}</div>;
}
