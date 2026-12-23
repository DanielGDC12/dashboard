import { Suspense } from "react";
import Link from "next/link";
import { getAuditoria, type LinhaAuditoria } from "@/lib/auditoria/data";
import { GRUPOS, limparBusca, type GrupoAuditoria } from "@/lib/auditoria/eventos";
import { requireUser } from "@/lib/auth/dal";
import { SEM_PERMISSAO } from "@/lib/auth/permissoes";
import { plural } from "@/lib/territorio/status";
import { CarregandoTela } from "@/components/painel/carregando";
import { EstadoVazio, SemPermissao } from "@/components/painel/estados";
import { CadeadoIcon } from "@/components/publicacoes/icons";
import { ChipLink } from "@/components/publicacoes/ui";
import { PageHead, PillLink, SectionCard, pillClass } from "@/components/territorio/ui";
import { AbasUsuarios } from "@/components/usuarios/abas";
import { DataHora, Tabela, roleLabel } from "@/components/usuarios/ui";

/** Figma "10 · Usuários e auditoria" › Auditoria. Só administradores. */
export default function AuditoriaPage({ searchParams }: PageProps<"/usuarios/auditoria">) {
  return (
    <main className="flex w-full flex-col gap-[22px] px-5 pb-12 pt-6 lg:px-8 lg:pt-8">
      <Suspense
        fallback={
          <CarregandoTela rotulo="Carregando auditoria">
            <div className="h-[480px] animate-pulse rounded-[10px] bg-fundo-bloco" />
          </CarregandoTela>
        }
      >
        <Conteudo searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

function href(grupo: GrupoAuditoria | null, q: string, pagina = 1) {
  const p = new URLSearchParams();
  if (grupo) p.set("f", grupo);
  if (q) p.set("q", q);
  if (pagina > 1) p.set("p", String(pagina));
  const s = p.toString();
  return `/usuarios/auditoria${s ? `?${s}` : ""}`;
}

async function Conteudo({ searchParams }: { searchParams: PageProps<"/usuarios/auditoria">["searchParams"] }) {
  const sp = await searchParams;
  const grupo = GRUPOS.find((g) => g.key === sp.f)?.key ?? null;
  const q = typeof sp.q === "string" ? limparBusca(sp.q) : "";
  const n = Number(sp.p);
  const pagina = Number.isInteger(n) && n > 0 && n < 100_000 ? n : 1;
  const a = await getAuditoria({ grupo, busca: q, pagina });

  if (!a) {
    const user = await requireUser();
    return (
      <SemPermissao
        tela="Auditoria"
        perfil={roleLabel(user.role)}
        titulo="Você não tem acesso à auditoria"
        motivo={SEM_PERMISSAO.ver_auditoria}
        acoes={
          <PillLink href="/usuarios" variant="neutro">
            Ver usuários
          </PillLink>
        }
      />
    );
  }

  return (
    <>
      <PageHead title="Auditoria" description="Registro de acessos e alterações do painel. Ninguém edita nem apaga." />
      <AbasUsuarios atual="auditoria" />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <ChipLink href={href(null, q)} ativo={!grupo} label="Tudo" />
          {GRUPOS.map((g) => (
            <ChipLink key={g.key} href={href(g.key, q)} ativo={grupo === g.key} label={g.label} />
          ))}
        </div>
        <form action="/usuarios/auditoria" role="search" className="flex w-full gap-2 sm:w-auto">
          {grupo && <input type="hidden" name="f" value={grupo} />}
          <label htmlFor="busca-auditoria" className="sr-only">
            Buscar por e-mail
          </label>
          <input
            id="busca-auditoria"
            name="q"
            defaultValue={q}
            placeholder="Buscar por e-mail"
            className="h-[34px] w-full rounded-full bg-cinza px-4 text-[14px] text-grafite placeholder:text-texto-secundario focus:outline-none focus:ring-2 focus:ring-verde/30 sm:w-[260px]"
          />
          <button type="submit" className={pillClass("neutro")}>
            Buscar
          </button>
        </form>
      </div>

      <SectionCard id="registros" title="Registros" subtitle={`${plural(a.total, "registro", "registros")}, do mais recente para o mais antigo`}>
        <Tabela
          colunas={[{ label: "Quando" }, { label: "Quem" }, { label: "O quê" }, { label: "IP" }]}
          linhas={a.linhas.map((l) => ({
            key: String(l.id),
            celulas: [
              <DataHora key="d" iso={l.em} />,
              <span key="q" className="font-semibold text-grafite [overflow-wrap:anywhere]">
                {l.quem ?? "—"}
              </span>,
              <OQue key="o" l={l} />,
              <span key="i" className="font-mono text-[12.5px] text-texto-secundario">
                {l.ip ?? "—"}
              </span>,
            ],
          }))}
          vazio={
            pagina > 1 && a.total > 0 ? (
              <EstadoVazio
                titulo="Nenhum registro nesta página"
                acoes={
                  <PillLink href={href(grupo, q)} variant="neutro">
                    Ir para a primeira
                  </PillLink>
                }
              />
            ) : grupo || q ? (
              <EstadoVazio
                titulo="Nenhum registro com esses filtros"
                acoes={
                  <PillLink href="/usuarios/auditoria" variant="neutro">
                    Limpar filtros
                  </PillLink>
                }
              />
            ) : (
              <EstadoVazio icone={<CadeadoIcon className="size-7" />} titulo="Nada registrado ainda">
                Acessos e alterações do painel aparecem aqui assim que acontecem.
              </EstadoVazio>
            )
          }
        />
        {a.totalPaginas > 1 && (
          <nav aria-label="Páginas da auditoria" className="flex items-center justify-between gap-3 py-3 text-[14px] text-texto-secundario">
            <span>
              Página {a.pagina} de {a.totalPaginas}
            </span>
            <span className="flex gap-2">
              {a.pagina > 1 && (
                <PillLink href={href(grupo, q, Math.min(a.pagina - 1, a.totalPaginas))} variant="neutro">
                  Mais recentes
                </PillLink>
              )}
              {a.pagina < a.totalPaginas && (
                <PillLink href={href(grupo, q, a.pagina + 1)} variant="neutro">
                  Mais antigos
                </PillLink>
              )}
            </span>
          </nav>
        )}
      </SectionCard>
    </>
  );
}

function OQue({ l }: { l: LinhaAuditoria }) {
  return (
    <span className="block">
      <span className={`font-semibold ${l.alerta ? "text-erro" : "text-grafite"}`}>{l.titulo}</span>
      {l.publicacaoId && (
        <>
          {" · "}
          {l.versaoEnviada ? (
            <Link href={`/publicacoes/${l.publicacaoId}`} className="text-verde underline underline-offset-2">
              v{l.publicacaoId}
            </Link>
          ) : (
            `v${l.publicacaoId}`
          )}
        </>
      )}
      {(l.afetado || l.detalhe) && (
        <span className="block text-[13px] leading-[18.9px] text-texto-secundario [overflow-wrap:anywhere]">
          {[l.afetado, l.detalhe].filter(Boolean).join(" · ")}
        </span>
      )}
    </span>
  );
}
