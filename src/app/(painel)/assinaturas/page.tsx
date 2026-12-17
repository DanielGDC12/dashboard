import { Suspense } from "react";
import { unstable_rethrow } from "next/navigation";
import { requireUser } from "@/lib/auth/dal";
import { SITUACOES, type Situacao } from "@/lib/assinaturas/area";
import { POR_TELA, consultarAssinaturas, type ConsultaAssinaturas, type FiltroStatus } from "@/lib/assinaturas/consulta";
import { fmt, formatCep, plural } from "@/lib/territorio/status";
import { LacunaNote, PageHead, PillLink, SectionCard } from "@/components/territorio/ui";
import { Tabela } from "@/components/usuarios/ui";
import { ChipLink, DOT } from "@/components/publicacoes/ui";
import { DiaEntrega, ProximaEntrega, RegiaoCell, SITUACAO, SituacaoTag, frequenciaLabel } from "@/components/assinaturas/ui";

/**
 * Aba Assinaturas: ativas e pausadas, consultadas na VTEX a cada acesso
 * (sem cron nem cópia no banco, por enquanto). Só dados não pessoais:
 * ID da assinatura, plano, dia, próxima entrega, CEP, região e situação na área.
 */
export default function AssinaturasPage({ searchParams }: PageProps<"/assinaturas">) {
  return (
    <main className="flex w-full flex-col gap-[22px] px-5 pb-12 pt-6 lg:px-8 lg:pt-8">
      <PageHead
        title="Assinaturas"
        description="Ativas e pausadas, consultadas na VTEX na hora. Sem dados de clientes: só a assinatura, o plano, o CEP e a região."
      />
      <Suspense fallback={<ListaSkeleton />}>
        <Conteudo searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const FILTROS: { key: FiltroStatus; param: string | null; label: string; dot: string }[] = [
  { key: "ATIVA", param: null, label: "Ativas", dot: DOT.verde },
  { key: "PAUSADA", param: "pausadas", label: "Pausadas", dot: DOT.atencao },
];

function href(filtro: FiltroStatus, pagina = 1) {
  const p = new URLSearchParams();
  const param = FILTROS.find((f) => f.key === filtro)?.param;
  if (param) p.set("status", param);
  if (pagina > 1) p.set("pagina", String(pagina));
  const s = p.toString();
  return `/assinaturas${s ? `?${s}` : ""}`;
}

async function Conteudo({ searchParams }: { searchParams: PageProps<"/assinaturas">["searchParams"] }) {
  const sp = await searchParams;
  const filtro: FiltroStatus = sp.status === "pausadas" ? "PAUSADA" : "ATIVA";
  const n = typeof sp.pagina === "string" ? Number.parseInt(sp.pagina, 10) : 1;
  const pagina = Number.isFinite(n) ? Math.min(Math.max(n, 1), 5000) : 1;
  // key: troca de filtro/página mostra o carregamento de novo.
  return (
    <Suspense key={`${filtro}-${pagina}`} fallback={<ListaSkeleton />}>
      <Lista filtro={filtro} pagina={pagina} />
    </Suspense>
  );
}

async function Lista({ filtro, pagina }: { filtro: FiltroStatus; pagina: number }) {
  await requireUser();
  let r: ConsultaAssinaturas;
  try {
    r = await consultarAssinaturas(filtro, pagina);
  } catch (err) {
    unstable_rethrow(err);
    return (
      <LacunaNote>
        Não foi possível consultar as assinaturas na VTEX agora. {(err as Error).message}
      </LacunaNote>
    );
  }

  const contagem = new Map<Situacao, number>();
  for (const l of r.linhas) contagem.set(l.situacao, (contagem.get(l.situacao) ?? 0) + 1);
  const hora = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(r.consultadoEm));
  const total = r.totais[filtro];

  return (
    <>
      <div className="flex flex-wrap items-center gap-2.5">
        {FILTROS.map((f) => (
          <ChipLink
            key={f.key}
            href={href(f.key)}
            ativo={f.key === filtro}
            label={f.label}
            dot={f.dot}
            count={r.totais[f.key] != null ? fmt(r.totais[f.key]!) : undefined}
          />
        ))}
        <p className="ml-auto text-[13px] leading-[18.9px] text-texto-secundario">Consultado na VTEX às {hora}</p>
      </div>

      <SectionCard
        id="lista"
        title={FILTROS.find((f) => f.key === filtro)!.label}
        subtitle={
          total != null
            ? `${plural(total, "assinatura", "assinaturas")} · página ${fmt(r.pagina)} de ${fmt(r.totalPaginas)} · ${POR_TELA} por página`
            : `Página ${fmt(r.pagina)}`
        }
        action={
          contagem.size > 0 ? (
            <ul aria-label="Situação na área nesta página" className="flex flex-wrap gap-1.5">
              {SITUACOES.filter((s) => contagem.has(s)).map((s) => (
                <li key={s} title={SITUACAO[s].ajuda} className="rounded-full bg-fundo-bloco px-2.5 py-1 text-[12px] font-semibold text-grafite">
                  {SITUACAO[s].label} {contagem.get(s)}
                </li>
              ))}
            </ul>
          ) : undefined
        }
      >
        <Tabela
          colunas={[
            { label: "ID VTEX" },
            { label: "Plano" },
            { label: "Dia" },
            { label: "Próxima entrega" },
            { label: "CEP" },
            { label: "Região" },
            { label: "Situação na área" },
          ]}
          linhas={r.linhas.map((l) => ({
            key: l.id,
            celulas: [
              <span key="id" className="font-mono text-[12px] text-texto-secundario" title={l.id}>
                {l.id.length > 14 ? `${l.id.slice(0, 6)}…${l.id.slice(-6)}` : l.id}
              </span>,
              <span key="f">{frequenciaLabel(l.frequencia)}</span>,
              <DiaEntrega key="d" dia={l.diaEntrega} />,
              <ProximaEntrega key="p" data={l.proximoCiclo} pula={l.pulaProximo} />,
              <span key="c" className="font-mono text-[13px] whitespace-nowrap">
                {l.cep ? formatCep(l.cep) : "—"}
              </span>,
              <RegiaoCell key="r" regiao={l.regiao} retirada={l.retirada} />,
              <SituacaoTag key="s" situacao={l.situacao} />,
            ],
          }))}
          vazio={pagina > 1 ? "Nenhuma assinatura nesta página." : "Nenhuma assinatura com esse status."}
        />

        <nav aria-label="Paginação" className="flex flex-wrap items-center justify-between gap-3 py-4">
          <p className="text-[13px] leading-[18.9px] text-texto-secundario">
            A VTEX não mantém a ordem entre consultas: ao trocar de página, uma assinatura pode se repetir ou não aparecer.
            {r.repetidas > 0 && ` ${plural(r.repetidas, "repetida foi omitida", "repetidas foram omitidas")} nesta página.`}
            {r.invalidas > 0 && ` ${plural(r.invalidas, "item veio", "itens vieram")} fora do formato e não aparece${r.invalidas > 1 ? "m" : ""}.`}
          </p>
          <div className="flex gap-2">
            {r.pagina > 1 && (
              <PillLink href={href(filtro, r.pagina - 1)} variant="neutro">
                Anterior
              </PillLink>
            )}
            {r.pagina < r.totalPaginas && (
              <PillLink href={href(filtro, r.pagina + 1)} variant="neutro">
                Próxima
              </PillLink>
            )}
          </div>
        </nav>
      </SectionCard>
    </>
  );
}

function ListaSkeleton() {
  return (
    <div aria-busy="true" aria-label="Consultando assinaturas na VTEX" className="flex flex-col gap-[22px]">
      <div className="flex gap-2.5">
        <div className="h-9 w-32 animate-pulse rounded-full bg-cinza" />
        <div className="h-9 w-32 animate-pulse rounded-full bg-cinza" />
      </div>
      <div className="h-[480px] animate-pulse rounded-[10px] bg-fundo-bloco" />
    </div>
  );
}
