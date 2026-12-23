import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getEstado, getPoliticas, notaFeriados, pico, topDias } from "@/lib/territorio/data";
import { FreteCorte, KpiDiaFora } from "@/components/territorio/frete";
import { diaCurto, diaNome, fmt, pct, plural } from "@/lib/territorio/status";
import { AreaTable, FiltroChips, FiltroProvider, type Linha } from "@/components/territorio/filtro";
import { DownloadIcon } from "@/components/territorio/icons";
import { LevelBar } from "@/components/territorio/level-bar";
import { Mapa } from "@/components/territorio/mapa";
import { MapaTerritorio } from "@/components/territorio/mapa-territorio";
import { MapaFocoProvider } from "@/components/territorio/mapa-foco";
import { visaoEstado } from "@/lib/mapa/visao";
import {
  KpiGrid,
  MapaBusca,
  NomeLink,
  Num,
  PctCell,
  TerritorioMain,
  TerritorioSkeleton,
  chipOpcoes,
  nivelBrasil,
  nivelEstado,
  opcoesCidades,
} from "@/components/territorio/shared";
import {
  EmBreveButton,
  KpiCard,
  KpiNote,
  KpiNumber,
  PageHead,
  PillLink,
  ProgressBar,
  SectionCard,
  StatusTag,
} from "@/components/territorio/ui";

/** Figma "02b · Território — Estado SP" (2868:604). */
export default function TerritorioEstadoPage({ params }: PageProps<"/territorio/[uf]">) {
  return (
    <TerritorioMain>
      <Suspense fallback={<TerritorioSkeleton />}>
        <Estado params={params} />
      </Suspense>
    </TerritorioMain>
  );
}

async function Estado({ params }: { params: PageProps<"/territorio/[uf]">["params"] }) {
  const { uf } = await params;
  const [r, politicas] = await Promise.all([getEstado(uf), getPoliticas()]);
  if (!r) notFound();
  const { t, estado } = r;

  const atendidas = estado.cidades.filter((c) => c.ativo);
  const comEntrega = estado.cidades.filter((c) => c.status !== "fechado");
  const fechadas = estado.cidades.length - comEntrega.length;
  const top = topDias(estado.entregas, 2);
  const p = pico(estado.entregas);
  const visao = await visaoEstado(estado);
  const legenda = { liberado: "Liberada", parcial: "Parcial", fechado: "Fechada" };
  const cidades = [...estado.cidades].sort((a, b) => b.assinantes - a.assinantes || a.nome.localeCompare(b.nome));

  const linhas: Linha[] = cidades.map((c) => {
    const fechada = c.status === "fechado";
    const bairrosAbertos = c.bairros.filter((b) => b.status !== "fechado").length;
    return {
      key: c.ibge,
      status: c.status,
      celulas: [
        <NomeLink key="n" href={c.href} nome={c.nome} fechado={fechada} />,
        <StatusTag key="s" status={c.status} genero="f" />,
        <PctCell key="p" pct={c.pct} status={c.status} />,
        fechada ? (
          <Num key="b" n={`0 / ${c.bairros.length}`} muted />
        ) : (
          <span key="b">
            <strong className="font-bold text-verde">{bairrosAbertos}</strong>
            <span className="text-texto-secundario"> / {c.bairros.length}</span>
          </span>
        ),
        <Num key="a" n={fmt(c.assinantes)} muted={c.assinantes === 0} />,
        <PillLink key="x" href={c.href} variant="neutro">
          {fechada ? "Abrir área" : "Abrir"}
        </PillLink>,
      ],
    };
  });

  return (
    <FiltroProvider>
      <LevelBar
        niveis={[nivelBrasil(t), nivelEstado(t, estado)]}
        proximo="Cidade"
        opcoes={opcoesCidades(estado)}
        acoes={
          <>
            <EmBreveButton variant="destaque">+ Estado</EmBreveButton>
            <EmBreveButton variant="destaque">+ Cidade</EmBreveButton>
          </>
        }
      />

      <PageHead
        title={estado.nome}
        tag={<StatusTag status={estado.status} />}
        description={[
          "Estado",
          plural(comEntrega.length, "cidade com entrega", "cidades com entrega"),
          plural(fechadas, "cidade fechada", "cidades fechadas"),
        ].join(" · ")}
        action={<EmBreveButton variant="primario">+ Cidade em {estado.sigla}</EmBreveButton>}
      />

      <KpiGrid>
        <KpiCard label="Área liberada">
          <KpiNumber>{estado.pct}%</KpiNumber>
          <ProgressBar value={estado.pct} status={estado.status} className="mt-2 h-1.5 w-full" />
          <KpiNote>nas {plural(atendidas.length, "cidade atendida", "cidades atendidas")}</KpiNote>
        </KpiCard>
        <KpiCard label="Assinantes">
          <KpiNumber>{fmt(estado.assinantes)}</KpiNumber>
          <KpiNote>{pct(estado.assinantes, t.brasil.assinantes)}% do total</KpiNote>
        </KpiCard>
        <KpiCard label="Entregas por dia">
          {top.length ? (
            <p className="text-[15px] leading-[25.5px] text-grafite">
              {top.map((d, i) => (
                <span key={d.dia}>
                  {i > 0 && " · "}
                  <strong className="font-bold">{diaCurto(d.dia)}</strong> {fmt(d.total)}
                </span>
              ))}
            </p>
          ) : (
            <KpiNumber>0</KpiNumber>
          )}
          <KpiNote>{p ? `pico na ${diaNome(p.dia)} · ${fmt(estado.entregas.total)} na semana${notaFeriados(r.t)}` : `nenhuma entrega prevista${notaFeriados(r.t)}`}</KpiNote>
        </KpiCard>
        <KpiDiaFora n={estado.diaFora} />
      </KpiGrid>

      <FiltroChips
        opcoes={chipOpcoes(
          estado.cidades.map((c) => c.status),
          { todos: "Todas", liberado: "Liberadas", parcial: "Parciais", fechado: "Fechadas" },
        )}
      />

      <MapaFocoProvider>
        <div className="flex flex-col">
          {visao ? (
            <MapaTerritorio {...visao} rotulosLegenda={legenda} pontoLegenda="Cidade" />
          ) : (
            <Mapa
              mapa={`estado:${estado.sigla}`}
              areas={estado.cidades.map((c) => ({ chave: c.slug, nome: c.nome, status: c.status, pct: c.pct, href: c.href }))}
              rotulosLegenda={legenda}
            />
          )}
          <MapaBusca
            escopo={{ uf: estado.sigla }}
            placeholder="Buscar cidade, bairro, rua ou CEP"
            dica="Clique numa cidade para entrar nela"
          />
        </div>
      </MapaFocoProvider>

      <SectionCard
        id="cidades"
        title="Cidades"
        subtitle="Ordenadas por assinantes"
        action={
          <EmBreveButton variant="escuro-outline">
            <DownloadIcon />
            Exportar assinantes desta visão
          </EmBreveButton>
        }
      >
        <div className="mb-4">
          <FreteCorte politicas={politicas} uf={estado.sigla} dias={[]} />
          <p className="mt-1 text-[13px] text-texto-secundario">Capacidade por cidade ainda não tem fonte.</p>
        </div>
        <AreaTable
          colunas={[
            { label: "Cidade" },
            { label: "Status" },
            { label: "% Liberada" },
            { label: "Bairros", align: "right" },
            { label: "Assinantes", align: "right" },
            { label: "Ações", align: "right", srOnly: true },
          ]}
          linhas={linhas}
          vazio={`Nenhuma cidade cadastrada em ${estado.nome}`}
        />
      </SectionCard>
    </FiltroProvider>
  );
}
