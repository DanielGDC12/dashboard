import { Suspense, type ReactNode } from "react";
import { unstable_rethrow } from "next/navigation";
import { requireUser } from "@/lib/auth/dal";
import { SITUACOES } from "@/lib/assinaturas/area";
import { PLANOS, cepComHifen, hrefAssinaturas, lerFiltros, planoParam, temFiltro, type Filtros, type FiltroStatus } from "@/lib/assinaturas/filtros";
import { POR_PAGINA, listarAssinaturas, type Copia, type ListaAssinaturas } from "@/lib/assinaturas/lista";
import { FREQUENCIA_LABEL } from "@/lib/assinaturas/projecao";
import { fmt, formatCep, plural } from "@/lib/territorio/status";
import { LacunaNote, PageHead, PillLink, SectionCard, pillClass } from "@/components/territorio/ui";
import { Tabela } from "@/components/usuarios/ui";
import { CarregandoTela } from "@/components/painel/carregando";
import { EstadoVazio } from "@/components/painel/estados";
import { PessoasIcon } from "@/components/publicacoes/icons";
import { ChipLink, DOT } from "@/components/publicacoes/ui";
import { DiaEntrega, ProximaEntrega, RegiaoCell, SITUACAO, SituacaoTag, frequenciaLabel } from "@/components/assinaturas/ui";

/**
 * Aba Assinaturas: ativas e pausadas da cópia diária da VTEX (cron 06:00).
 * Filtros Plano, Região (faixa de CEP) e Situação, que se somam (E).
 * Só dados não pessoais: ID da assinatura, plano, dia, próxima entrega, CEP,
 * região e situação na área.
 */
export default function AssinaturasPage({ searchParams }: PageProps<"/assinaturas">) {
  return (
    <main className="flex w-full flex-col gap-[22px] px-5 pb-12 pt-6 lg:px-8 lg:pt-8">
      <PageHead
        title="Assinaturas"
        description="Ativas e pausadas, copiadas da VTEX uma vez por dia. Sem dados de clientes: só a assinatura, o plano, o CEP e a região."
      />
      <Suspense fallback={<ListaSkeleton />}>
        <Conteudo searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const STATUS: { key: FiltroStatus; label: string; dot: string }[] = [
  { key: "ATIVA", label: "Ativas", dot: DOT.verde },
  { key: "PAUSADA", label: "Pausadas", dot: DOT.atencao },
];

async function Conteudo({ searchParams }: { searchParams: PageProps<"/assinaturas">["searchParams"] }) {
  const f = lerFiltros(await searchParams);
  const chave = hrefAssinaturas(f, { pagina: f.pagina });
  // key: troca de filtro/página remonta o formulário e mostra o carregamento de novo.
  return (
    <>
      <FormFiltros key={`form-${chave}`} f={f} />
      <Suspense key={chave} fallback={<ListaSkeleton semFiltros />}>
        <Lista f={f} />
      </Suspense>
    </>
  );
}

// -----------------------------------------------------------------------------
// Filtros
// -----------------------------------------------------------------------------
const LABEL = "text-[12px] font-bold uppercase leading-[17.4px] tracking-[0.6px] text-texto-secundario";
const CAMPO =
  "mt-2 h-11 rounded-[8px] border border-borda-forte bg-white px-3 text-[15px] text-grafite outline-none transition focus:border-verde focus:ring-2 focus:ring-verde/20";

function Campo({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col">
      <span className={LABEL}>{label}</span>
      {children}
    </label>
  );
}

function FormFiltros({ f }: { f: Filtros }) {
  return (
    <form action="/assinaturas" role="search" aria-label="Filtrar assinaturas" className="rounded-[10px] border border-borda bg-white p-5">
      {f.status === "PAUSADA" && <input type="hidden" name="status" value="pausadas" />}
      <div className="flex flex-wrap items-end gap-4">
        <Campo label="Plano">
          <select name="plano" defaultValue={f.plano ? planoParam(f.plano) : ""} className={`${CAMPO} w-[190px]`}>
            <option value="">Todos</option>
            {PLANOS.map((p) => (
              <option key={p} value={planoParam(p)}>
                {FREQUENCIA_LABEL[p]}
              </option>
            ))}
          </select>
        </Campo>

        <fieldset className="flex flex-col">
          <legend className={LABEL}>Região (faixa de CEP)</legend>
          <div className="flex items-center gap-2">
            <input
              name="cep_de"
              aria-label="CEP inicial"
              defaultValue={f.cepDe ? cepComHifen(f.cepDe) : ""}
              placeholder="00000-000"
              inputMode="numeric"
              maxLength={9}
              autoComplete="off"
              className={`${CAMPO} w-[130px] font-mono`}
            />
            <span className="mt-2 text-[14px] text-texto-secundario">até</span>
            <input
              name="cep_ate"
              aria-label="CEP final"
              defaultValue={f.cepAte ? cepComHifen(f.cepAte) : ""}
              placeholder="99999-999"
              inputMode="numeric"
              maxLength={9}
              autoComplete="off"
              className={`${CAMPO} w-[130px] font-mono`}
            />
          </div>
        </fieldset>

        <Campo label="Situação na área">
          <select name="situacao" defaultValue={f.situacao?.toLowerCase() ?? ""} className={`${CAMPO} w-[210px]`}>
            <option value="">Todas</option>
            {SITUACOES.map((s) => (
              <option key={s} value={s.toLowerCase()}>
                {SITUACAO[s].label}
              </option>
            ))}
          </select>
        </Campo>

        <div className="flex items-center gap-2">
          <button type="submit" className={pillClass("primario")}>
            Filtrar
          </button>
          {temFiltro(f) && (
            <PillLink href={hrefAssinaturas(f, { plano: null, cepDe: null, cepAte: null, situacao: null })} variant="neutro">
              Limpar filtros
            </PillLink>
          )}
        </div>
      </div>
      <p className="mt-3 text-[13px] leading-[18.9px] text-texto-secundario">
        Os filtros se somam: aparecem só as assinaturas que atendem a todos. CEP incompleto vale como começo (054 = 05400-000 a
        05499-999); deixe um dos lados vazio para uma faixa aberta.
      </p>
    </form>
  );
}

function descreverFiltros(f: Filtros) {
  const partes: string[] = [];
  if (f.plano) partes.push(FREQUENCIA_LABEL[f.plano].toLowerCase());
  if (f.cepDe && f.cepAte) partes.push(`CEP ${cepComHifen(f.cepDe)} a ${cepComHifen(f.cepAte)}`);
  else if (f.cepDe) partes.push(`CEP a partir de ${cepComHifen(f.cepDe)}`);
  else if (f.cepAte) partes.push(`CEP até ${cepComHifen(f.cepAte)}`);
  if (f.situacao) partes.push(SITUACAO[f.situacao].label.toLowerCase());
  return partes.join(" · ");
}

// -----------------------------------------------------------------------------
// Lista
// -----------------------------------------------------------------------------
const quando = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })
    .format(new Date(iso))
    .replace(", ", " às ");

function AvisoCopia({ ultima, ultimaOk }: { ultima: Copia | null; ultimaOk: Copia | null }) {
  if (!ultimaOk) {
    return (
      <LacunaNote>
        {ultima?.parada
          ? `A primeira cópia das assinaturas parou no meio (começou em ${quando(ultima.iniciadaEm)}), e a lista está incompleta. Rode o cron de novo na Vercel (Settings → Cron Jobs → Run): ela continua de onde parou.`
          : ultima?.status === "EM_ANDAMENTO"
          ? `A primeira cópia das assinaturas está sendo feita (desde ${quando(ultima.iniciadaEm)}). Até terminar, a lista está incompleta. Volte em alguns minutos.`
          : "Nenhuma cópia das assinaturas terminou ainda, então a lista pode estar incompleta. Ela roda todo dia entre 06:00 e 06:59; para a primeira carga, rode o cron na Vercel (Settings → Cron Jobs → Run)."}
        {ultima?.status === "FALHA" && ` A última tentativa (${quando(ultima.iniciadaEm)}) falhou: ${ultima.erro ?? "sem detalhe"}.`}
      </LacunaNote>
    );
  }
  if (ultima && ultima !== ultimaOk && ultima.iniciadaEm !== ultimaOk.iniciadaEm) {
    return (
      <LacunaNote>
        {ultima.parada
          ? `A atualização de ${quando(ultima.iniciadaEm)} parou no meio. A lista mistura a cópia de ${quando(ultimaOk.iniciadaEm)} com o que já foi atualizado; o cron continua de onde parou.`
          : ultima.status === "EM_ANDAMENTO"
          ? `Atualizando a cópia desde ${quando(ultima.iniciadaEm)}. Enquanto isso, a lista mistura a cópia de ${quando(ultimaOk.iniciadaEm)} com o que já foi atualizado.`
          : `A atualização de ${quando(ultima.iniciadaEm)} falhou (${ultima.erro ?? "sem detalhe"}). A lista é da cópia de ${quando(ultimaOk.iniciadaEm)}, com o que a tentativa chegou a atualizar.`}
      </LacunaNote>
    );
  }
  return null;
}

async function Lista({ f }: { f: Filtros }) {
  await requireUser();
  let r: ListaAssinaturas;
  try {
    r = await listarAssinaturas(f);
  } catch (err) {
    unstable_rethrow(err);
    return <LacunaNote>Não foi possível ler as assinaturas agora. {(err as Error).message}</LacunaNote>;
  }

  const total = r.totais[f.status];
  const filtros = descreverFiltros(f);
  const copia = r.ultimaOk;

  return (
    <>
      <AvisoCopia ultima={r.ultima} ultimaOk={r.ultimaOk} />

      <div className="flex flex-wrap items-center gap-2.5">
        {STATUS.map((s) => (
          <ChipLink
            key={s.key}
            href={hrefAssinaturas(f, { status: s.key })}
            ativo={s.key === f.status}
            label={s.label}
            dot={s.dot}
            count={fmt(r.totais[s.key])}
          />
        ))}
        {copia && (
          <p
            className="ml-auto text-[13px] leading-[18.9px] text-texto-secundario"
            title={copia.totalVtex != null ? `A VTEX informou ${fmt(copia.totalVtex)} ativas e pausadas nessa cópia.` : undefined}
          >
            Cópia da VTEX de {quando(copia.finalizadaEm ?? copia.iniciadaEm)}
          </p>
        )}
      </div>

      <SectionCard
        id="lista"
        title={STATUS.find((s) => s.key === f.status)!.label}
        subtitle={`${plural(total, "assinatura", "assinaturas")}${filtros ? ` com ${filtros}` : ""} · página ${fmt(r.pagina)} de ${fmt(r.totalPaginas)} · ${POR_PAGINA} por página`}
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
          vazio={
            f.pagina > 1 && total > 0 ? (
              <EstadoVazio
                titulo="Nenhuma assinatura nesta página"
                acoes={
                  <PillLink href={hrefAssinaturas(f, { pagina: 1 })} variant="neutro">
                    Ir para a primeira
                  </PillLink>
                }
              />
            ) : temFiltro(f) ? (
              <EstadoVazio
                titulo="Nenhuma assinatura atende a todos esses filtros"
                acoes={
                  <PillLink href={hrefAssinaturas(f, { plano: null, cepDe: null, cepAte: null, situacao: null })} variant="neutro">
                    Limpar filtros
                  </PillLink>
                }
              >
                Os filtros se somam. Tire um deles ou aumente a faixa de CEP.
              </EstadoVazio>
            ) : (
              <EstadoVazio
                icone={<PessoasIcon className="size-7" />}
                titulo={f.status === "PAUSADA" ? "Nenhuma assinatura pausada" : "Nenhuma assinatura ativa"}
              >
                {copia ? "A última cópia da VTEX não trouxe nenhuma." : "A lista aparece depois da primeira cópia da VTEX."}
              </EstadoVazio>
            )
          }
        />

        {r.totalPaginas > 1 && (
          <nav aria-label="Paginação" className="flex flex-wrap items-center justify-end gap-2 py-4">
            {r.pagina > 1 && (
              <PillLink href={hrefAssinaturas(f, { pagina: r.pagina - 1 })} variant="neutro">
                Anterior
              </PillLink>
            )}
            {r.pagina < r.totalPaginas && (
              <PillLink href={hrefAssinaturas(f, { pagina: r.pagina + 1 })} variant="neutro">
                Próxima
              </PillLink>
            )}
          </nav>
        )}
      </SectionCard>
    </>
  );
}

function ListaSkeleton({ semFiltros }: { semFiltros?: boolean }) {
  return (
    <CarregandoTela rotulo="Carregando assinaturas">
      <div className="flex flex-col gap-[22px]">
        {!semFiltros && <div className="h-[132px] animate-pulse rounded-[10px] bg-fundo-bloco" />}
        <div className="flex gap-2.5">
          <div className="h-9 w-32 animate-pulse rounded-full bg-cinza" />
          <div className="h-9 w-32 animate-pulse rounded-full bg-cinza" />
        </div>
        <div className="h-[480px] animate-pulse rounded-[10px] bg-fundo-bloco" />
      </div>
    </CarregandoTela>
  );
}
