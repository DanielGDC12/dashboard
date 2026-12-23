import { Suspense } from "react";
import Link from "next/link";
import { getRevisao, type FiltroAssinatura } from "@/lib/publicacoes/data";
import { requireUser } from "@/lib/auth/dal";
import { pode } from "@/lib/auth/permissoes";
import { CarregandoTela } from "@/components/painel/carregando";
import { ROLE_LABEL } from "@/components/painel/header";
import { pillClass } from "@/components/territorio/ui";
import { PublicarPainel } from "@/components/publicacoes/publicar-painel";
import { AlteracoesPendentes, AssinaturasImpactadas, EntregasPorDia, ImpactoAssinantes, RevisaoSomenteConsulta } from "@/components/publicacoes/revisao";
import { Tag, VoltarLink, haQuanto } from "@/components/publicacoes/ui";

/**
 * Figma "05 · Revisão e publicação" (2868:2149). Mostra o rascunho em REVISAO,
 * o impacto calculado na análise e publica no Iota.Hub (publicarAction).
 */
export default function RevisaoPage({ searchParams }: PageProps<"/publicacoes/revisao">) {
  return (
    <main className="flex w-full flex-col gap-[22px] px-5 pb-12 pt-6 lg:px-8 lg:pt-8">
      <VoltarLink href="/">Voltar para o território</VoltarLink>
      <Suspense fallback={<RevisaoSkeleton />}>
        <Revisao searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const FILTROS: FiltroAssinatura[] = ["todas", "muda", "pula", "duplica"];

async function Revisao({ searchParams }: { searchParams: PageProps<"/publicacoes/revisao">["searchParams"] }) {
  const sp = await searchParams;
  const f = typeof sp.f === "string" && FILTROS.includes(sp.f as FiltroAssinatura) ? (sp.f as FiltroAssinatura) : "todas";
  const p = Number(typeof sp.p === "string" ? sp.p : 1) || 1;
  const [user, r] = await Promise.all([requireUser(), getRevisao({ filtro: f, pagina: p })]);
  const podeEditar = pode(user, "editar");

  if (r.vazio) {
    return (
      <>
        <div className="border-b border-cinza pb-5">
          <h1 className="text-[32px] font-bold leading-10 tracking-[-0.3px] text-grafite">Revisão e publicação</h1>
        </div>
        <section className="rounded-[10px] border border-borda bg-white px-6 py-10 text-center">
          <p className="text-[18px] font-semibold text-grafite">Nenhuma versão em revisão</p>
          <p className="mx-auto mt-1 max-w-[520px] text-[14px] leading-[20.3px] text-texto-secundario">
            {r.rascunhosSoltos > 0
              ? `Há ${r.rascunhosSoltos} edições em rascunho no território que ainda não viraram uma versão.`
              : "Edite áreas e dias no território: as mudanças viram um rascunho que aparece aqui para revisar e publicar."}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <Link href="/" className={pillClass("destaque")}>
              Ir para o território
            </Link>
            <Link href="/publicacoes" className={pillClass("neutro")}>
              Ver publicações
            </Link>
          </div>
        </section>
      </>
    );
  }

  const { publicacao, autor } = r;
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 border-b border-cinza pb-[18px]">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[32px] font-bold leading-10 tracking-[-0.3px] text-grafite">Revisão e publicação</h1>
          <Tag tom="limao">Rascunho v{publicacao.id}</Tag>
          {publicacao.tipo === "CORRECAO" && publicacao.publicacao_origem_id && (
            <Link href={`/publicacoes/${publicacao.publicacao_origem_id}`} className="hover:underline">
              <Tag tom="outline">Correção da v{publicacao.publicacao_origem_id}</Tag>
            </Link>
          )}
        </div>
        <p className="pt-[9px] text-[14px] leading-[20.3px] text-texto-secundario">
          Editado por {autor.nome}
          {autor.role ? ` (${ROLE_LABEL[autor.role]})` : ""} {haQuanto(publicacao.criado_em)}
          {r.cidades.length ? ` · ${r.cidades.join(", ")}` : ""}
        </p>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(320px,407px)]">
        <div className="flex min-w-0 flex-col gap-[22px]">
          <AlteracoesPendentes itens={r.itens} podeEditar={podeEditar} />
          <EntregasPorDia antes={r.impacto.porDia.antes} depois={r.impacto.porDia.depois} />
          <AssinaturasImpactadas r={r} filtro={f} />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <p className="text-[16px] font-semibold leading-[23.2px] text-verde">Configurações da publicação</p>
          <ImpactoAssinantes r={r} />
          {podeEditar ? (
            <PublicarPainel
              publicacaoId={publicacao.id}
              hoje={r.hoje}
              vigenciaInicial={r.vigencia}
              diasNovos={r.diasNovos}
              temAnalise={!!r.analise}
              impactados={r.impacto.total}
              podePublicar={pode(user, "publicar")}
            />
          ) : (
            <RevisaoSomenteConsulta vigencia={r.vigencia} />
          )}
        </div>
      </div>
    </>
  );
}

function RevisaoSkeleton() {
  return (
    <CarregandoTela rotulo="Carregando revisão">
      <div className="flex animate-pulse flex-col gap-[22px]">
        <div className="h-[59px] border-b border-cinza">
          <div className="h-10 w-[320px] rounded bg-cinza" />
        </div>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_407px]">
          <div className="flex flex-col gap-[22px]">
            <div className="h-[415px] rounded-[10px] bg-fundo-bloco" />
            <div className="h-[434px] rounded-[10px] bg-fundo-bloco" />
          </div>
          <div className="flex flex-col gap-4">
            <div className="h-[307px] rounded-[10px] bg-fundo-bloco" />
            <div className="h-[534px] rounded-[10px] bg-fundo-bloco" />
          </div>
        </div>
      </div>
    </CarregandoTela>
  );
}
