import { Suspense } from "react";
import Link from "next/link";
import { requireUser } from "@/lib/auth/dal";
import { pode, rotuloRevisao, type Papel } from "@/lib/auth/permissoes";
import { listPublicacoes, type PublicacaoCard, type StatusPub } from "@/lib/publicacoes/data";
import { fmt, plural, searchKey } from "@/lib/territorio/status";
import { ROLE_LABEL } from "@/components/painel/header";
import { CarregandoTela } from "@/components/painel/carregando";
import { EstadoVazio } from "@/components/painel/estados";
import { PillLink } from "@/components/territorio/ui";
import { SearchIcon } from "@/components/territorio/icons";
import { CadeadoIcon, InfoIcon, PublicarIcon } from "@/components/publicacoes/icons";
import { BadgesVersao, ImpactoAssinaturasTag } from "@/components/publicacoes/status";
import { Card, ChipLink, DOT, StatusPubBadge, Tag, quando } from "@/components/publicacoes/ui";
import type { UserRole } from "@/lib/auth/whitelist";

/**
 * Figma "06 · Histórico de versões" (2868:2509). Cada versão com o status
 * devolvido pelo Iota.Hub e a trilha de alterações.
 */
export default function PublicacoesPage({ searchParams }: PageProps<"/publicacoes">) {
  return (
    <main className="flex w-full flex-col gap-[22px] px-5 pb-12 pt-6 lg:px-8 lg:pt-8">
      <Suspense fallback={<HistoricoSkeleton />}>
        <Historico searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

type Filtro = "todas" | "revisao" | "processando" | "publicadas" | "falharam";
const FILTRO_STATUS: Record<Exclude<Filtro, "todas">, StatusPub> = {
  revisao: "REVISAO",
  processando: "ENVIADO",
  publicadas: "SUCESSO",
  falharam: "ERRO",
};

function href(f: Filtro, q: string) {
  const p = new URLSearchParams();
  if (f !== "todas") p.set("f", f);
  if (q) p.set("q", q);
  const s = p.toString();
  return `/publicacoes${s ? `?${s}` : ""}`;
}

async function Historico({ searchParams }: { searchParams: PageProps<"/publicacoes">["searchParams"] }) {
  const sp = await searchParams;
  const f: Filtro = typeof sp.f === "string" && sp.f in FILTRO_STATUS ? (sp.f as Filtro) : "todas";
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 80) : "";
  const [user, { cards, trilha }] = await Promise.all([requireUser(), listPublicacoes()]);

  const revisao = cards.find((c) => c.status === "REVISAO");
  const conta = (s: StatusPub) => cards.filter((c) => c.status === s).length;
  const chave = searchKey(q.replace(/^v/i, ""));
  const visiveis = cards
    .filter((c) => f === "todas" || c.status === FILTRO_STATUS[f])
    .filter((c) => !chave || searchKey([String(c.id), ...c.cidades, ...c.protocolos].join(" ")).includes(chave));

  const chips: { key: Filtro; label: string; count: number; dot?: string }[] = [
    { key: "todas", label: "Todas", count: cards.length },
    ...(conta("REVISAO") ? [{ key: "revisao" as const, label: "Em revisão", count: conta("REVISAO"), dot: DOT.limao }] : []),
    { key: "processando", label: "Processando", count: conta("ENVIADO"), dot: DOT.atencao },
    { key: "publicadas", label: "Publicadas", count: conta("SUCESSO"), dot: DOT.verde },
    { key: "falharam", label: "Falharam", count: conta("ERRO"), dot: DOT.erro },
  ];

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-cinza pb-5">
        <div>
          <h1 className="text-[32px] font-bold leading-10 tracking-[-0.3px] text-grafite">Publicações</h1>
          <p className="text-[15px] leading-[21.8px] text-texto-secundario">Cada versão leva as regras para a loja. Status devolvido pelo Iota.Hub.</p>
        </div>
        <div className="flex flex-wrap gap-2.5 pt-2">
          <button
            type="button"
            disabled
            title="Em breve"
            className="inline-flex h-11 cursor-not-allowed items-center rounded-full border border-verde bg-white px-7 text-[15px] font-semibold text-verde opacity-70"
          >
            Comparar versões
          </button>
          {revisao && (
            <Link
              href="/publicacoes/revisao"
              className="inline-flex h-11 items-center rounded-full bg-verde px-7 text-[15px] font-semibold text-white transition hover:bg-[#00463a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde"
            >
              {pode(user, "editar") ? "Revisar" : "Ver"} pendentes ({revisao.totalItens})
            </Link>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {chips.map((c) => (
            <ChipLink key={c.key} href={href(c.key, q)} ativo={f === c.key} label={c.label} count={c.key === "todas" || c.count ? c.count : undefined} dot={c.dot} />
          ))}
        </div>
        <form action="/publicacoes" role="search" className="relative w-full sm:w-[320px]">
          {f !== "todas" && <input type="hidden" name="f" value={f} />}
          <label htmlFor="busca-versao" className="sr-only">
            Buscar versão, região ou protocolo
          </label>
          <input
            id="busca-versao"
            name="q"
            defaultValue={q}
            placeholder="Buscar versão, região ou protocolo"
            className="h-10 w-full rounded-full bg-cinza pl-10 pr-12 text-[15px] leading-[19.5px] text-grafite placeholder:text-desabilitado-texto focus:outline-none focus:ring-2 focus:ring-verde/30"
          />
          <button type="submit" aria-label="Buscar" className="absolute right-3 top-2.5 cursor-pointer text-grafite">
            <SearchIcon />
          </button>
        </form>
      </div>

      {visiveis.length ? (
        <div className="grid gap-[18px] md:grid-cols-2 xl:grid-cols-3">
          {visiveis.map((c) => (
            <VersaoCard key={c.id} c={c} user={user} />
          ))}
        </div>
      ) : cards.length ? (
        <EstadoVazio
          moldura
          nivelTitulo="h2"
          titulo="Nenhuma versão com esses filtros"
          acoes={
            <PillLink href="/publicacoes" variant="neutro">
              Limpar filtros
            </PillLink>
          }
        />
      ) : (
        <EstadoVazio
          moldura
          nivelTitulo="h2"
          icone={<PublicarIcon className="size-7" />}
          titulo="Nenhuma versão criada ainda"
          acoes={
            <PillLink href="/" variant="destaque">
              Ir para o território
            </PillLink>
          }
        >
          {pode(user, "editar")
            ? "Edite os dias ou as ruas de um bairro: a mudança vira um rascunho, que aparece aqui."
            : "Quando a Gestão ou a Logística mudar uma área, a versão aparece aqui."}
        </EstadoVazio>
      )}

      <p className="flex items-start gap-2.5 rounded-[6px] border border-[#E0E0E0] bg-fundo-bloco px-4 py-[14px] text-[14px] leading-[20.3px] text-grafite">
        <span className="mt-px shrink-0">
          <InfoIcon />
        </span>
        Publicação por região e sem publicação parcial: se um CEP falhar, só aquela região fica pendente e a VTEX mantém o estado anterior.
      </p>

      <Card
        id="trilha"
        titulo="Trilha de alterações · imutável"
        icone={<CadeadoIcon />}
        acao={
          pode(user, "ver_auditoria") ? (
            <Link
              href="/usuarios/auditoria"
              className="text-[14px] font-semibold leading-6 text-verde underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde"
            >
              Ver auditoria completa
            </Link>
          ) : undefined
        }
      >
        {!trilha.length && <EstadoVazio icone={<CadeadoIcon className="size-7" />} titulo="Nada registrado ainda" />}
        <div className="-mx-6 overflow-x-auto px-6" hidden={!trilha.length}>
          <table className="w-full min-w-[720px] border-separate border-spacing-0 text-left">
            <thead>
              <tr>
                {["Quando", "Quem", "O quê", "Situação"].map((c) => (
                  <th
                    key={c}
                    scope="col"
                    className="h-[34px] bg-cinza px-3 text-[13px] font-bold uppercase leading-4 tracking-[0.3px] text-grafite first:rounded-l-[17px] first:pl-[18px] last:rounded-r-[17px]"
                  >
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {trilha.map((e, i) => (
                <tr key={i}>
                  <td className="h-[50px] border-b border-[#EFEFEF] pl-[18px] pr-3 text-[14px] whitespace-nowrap text-grafite">{quando(e.quando)}</td>
                  <td className="border-b border-[#EFEFEF] px-3 text-[14px] text-grafite">
                    <strong className="font-bold">{e.quem}</strong>{" "}
                    <span className="text-texto-secundario">{ROLE_LABEL[e.papel as UserRole] ?? e.papel}</span>
                  </td>
                  <td className="border-b border-[#EFEFEF] px-3 text-[14px] text-grafite">{e.oque}</td>
                  <td className="border-b border-[#EFEFEF] px-3">
                    {e.situacao.tipo === "status" ? <StatusPubBadge status={e.situacao.status} /> : <Tag tom="outline">Registrado</Tag>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

function Linha({ label, children, erro, ultima }: { label: string; children: React.ReactNode; erro?: boolean; ultima?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-[5px] text-[14px] leading-[20.3px] ${ultima ? "" : "border-b border-cinza"}`}>
      <span className="shrink-0 text-texto-secundario">{label}</span>
      <span className={`min-w-0 truncate text-right font-bold ${erro ? "text-erro" : "text-grafite"}`}>{children}</span>
    </div>
  );
}

function VersaoCard({ c, user }: { c: PublicacaoCard; user: Papel }) {
  const botao =
    c.status === "REVISAO"
      ? { href: "/publicacoes/revisao", label: rotuloRevisao(user) }
      : c.status === "ENVIADO"
        ? { href: `/publicacoes/${c.id}`, label: "Acompanhar" }
        : c.status === "ERRO" && pode(user, "editar")
          ? { href: `/publicacoes/${c.id}`, label: pode(user, "publicar") ? "Corrigir e reenviar" : "Corrigir" }
          : { href: `/publicacoes/${c.id}`, label: "Ver versão" };
  return (
    <article className={`flex flex-col rounded-[10px] border bg-white px-5 pb-5 pt-[18px] ${c.status === "ERRO" ? "border-[#F3B4BD]" : "border-borda"}`}>
      <div className="flex flex-wrap gap-1.5">
        <BadgesVersao status={c.status} regioes={c.regioes} />
        <ImpactoAssinaturasTag card={c} />
      </div>
      <h2 className="mt-[11px] text-[22px] font-bold leading-[31.9px] text-grafite">v{c.id}</h2>
      <p className="text-[14px] leading-[20.3px] text-texto-secundario">
        {c.tipo === "CORRECAO" && c.origemId ? `Correção da v${c.origemId} · ` : ""}
        {plural(c.totalItens, "alteração", "alterações")}
        {c.cidades.length ? ` · ${c.cidades.join(", ")}` : ""}
      </p>

      <div className="mt-3 flex flex-col gap-[7px]">
        {c.status === "REVISAO" ? (
          <>
            <Linha label="Criada">{quando(c.criadaEm)}</Linha>
            <Linha label="Status">Aguardando publicação</Linha>
          </>
        ) : (
          <>
            <Linha label="Enviada">{quando(c.enviadaEm)}</Linha>
            {c.status === "ENVIADO" && <Linha label="Status">Aguardando Iota.Hub…</Linha>}
            {c.status === "SUCESSO" && <Linha label="Publicada">{quando(c.publicadaEm)}</Linha>}
            {c.status === "ERRO" && (
              <Linha label="Falhou" erro>
                {c.itensErro ? plural(c.itensErro, "item com erro", "itens com erro") : (c.erro ?? "recusada")}
              </Linha>
            )}
          </>
        )}
        <Linha label="Assinaturas impactadas">{c.assinaturas == null ? "—" : fmt(c.assinaturas)}</Linha>
        <div className="flex items-baseline justify-between gap-3 py-[5px] text-[14px] leading-[20.3px]">
          <span className="text-texto-secundario">Protocolo</span>
          <span className="truncate font-mono text-[12.5px] font-medium text-grafite">{c.protocolos.length ? c.protocolos.join(" · ") : "—"}</span>
        </div>
      </div>

      <div className="mt-auto flex flex-col items-center gap-2.5 pt-4">
        <Link
          href={botao.href}
          className="inline-flex h-11 w-full items-center justify-center rounded-full bg-grafite text-[15px] font-semibold text-white transition hover:bg-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde"
        >
          {botao.label}
        </Link>
        {c.status === "ERRO" && (
          <Link href={`/publicacoes/${c.id}#log`} className="text-[14px] font-semibold leading-[20.3px] text-grafite underline">
            Ver diferenças e log
          </Link>
        )}
      </div>
    </article>
  );
}

function HistoricoSkeleton() {
  return (
    <CarregandoTela rotulo="Carregando publicações">
      <div className="flex animate-pulse flex-col gap-[22px]">
        <div className="h-[81px] border-b border-cinza">
          <div className="h-10 w-[240px] rounded bg-cinza" />
        </div>
        <div className="h-10 w-full rounded-full bg-fundo-bloco" />
        <div className="grid gap-[18px] md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="h-[350px] rounded-[10px] bg-fundo-bloco" />
          ))}
        </div>
      </div>
    </CarregandoTela>
  );
}
