import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getCidade, pico, topDias } from "@/lib/territorio/data";
import { diaCurto, diaNome, fmt, pct, plural } from "@/lib/territorio/status";
import { DayFlags } from "@/components/territorio/day-flags";
import { AreaTable, FiltroChips, FiltroProvider, type Linha } from "@/components/territorio/filtro";
import { DownloadIcon } from "@/components/territorio/icons";
import { LevelBar } from "@/components/territorio/level-bar";
import { Mapa } from "@/components/territorio/mapa";
import { MapaTerritorio } from "@/components/territorio/mapa-territorio";
import { MapaFocoProvider } from "@/components/territorio/mapa-foco";
import { visaoCidade } from "@/lib/mapa/visao";
import {
  KpiGrid,
  MapaBusca,
  NomeLink,
  Num,
  PctCell,
  TerritorioMain,
  TerritorioSkeleton,
  buscaCidade,
  chipOpcoes,
  nivelBrasil,
  nivelCidade,
  nivelEstado,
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

type Params = PageProps<"/territorio/[uf]/[cidade]">["params"];

/**
 * Figma "02c · Território — Cidade São Paulo" (2868:898). Primeira versão a partir
 * do padrão de 02a/02b: o frame não pôde ser lido no Figma ainda (limite do MCP).
 */
export default function TerritorioCidadePage({ params }: PageProps<"/territorio/[uf]/[cidade]">) {
  return (
    <TerritorioMain>
      <Suspense fallback={<TerritorioSkeleton />}>
        <Cidade params={params} />
      </Suspense>
    </TerritorioMain>
  );
}

async function Cidade({ params }: { params: Params }) {
  const { uf, cidade: slug } = await params;
  const r = await getCidade(uf, slug);
  if (!r) notFound();
  const { t, estado, cidade } = r;

  const abertos = cidade.bairros.filter((b) => b.status !== "fechado").length;
  const fechados = cidade.bairros.length - abertos;
  const top = topDias(cidade.entregas, 2);
  const p = pico(cidade.entregas);
  const visao = visaoCidade(cidade);
  const legenda = { liberado: "Liberado", parcial: "Parcial", fechado: "Fechado" };
  const bairros = [...cidade.bairros].sort(
    (a, b) => (a.zona?.nome ?? "~").localeCompare(b.zona?.nome ?? "~") || a.nome.localeCompare(b.nome),
  );

  const linhas: Linha[] = bairros.map((b) => {
    const fechado = b.status === "fechado";
    return {
      key: String(b.id),
      status: b.status,
      celulas: [
        <NomeLink key="n" href={b.href} nome={b.nome} fechado={fechado} />,
        <span key="z" className="text-texto-secundario">
          {b.zona?.nome ?? "—"}
        </span>,
        <StatusTag key="s" status={b.status} />,
        <PctCell key="p" pct={b.pct} status={b.status} />,
        <DayFlags key="d" dias={b.dias} compact apagado={fechado} />,
        <Num key="a" n={fmt(b.assinantes)} muted={b.assinantes === 0} />,
        <PillLink key="x" href={b.href} variant="neutro">
          Abrir
        </PillLink>,
      ],
    };
  });

  return (
    <FiltroProvider>
      <LevelBar niveis={[nivelBrasil(t), nivelEstado(t, estado), nivelCidade(estado, cidade)]} proximo="Bairro" />

      <PageHead
        title={cidade.nome}
        tag={<StatusTag status={cidade.status} genero="f" />}
        description={[
          `Cidade · ${cidade.uf}`,
          cidade.zonas.length ? plural(cidade.zonas.length, "zona", "zonas") : null,
          plural(abertos, "bairro com entrega", "bairros com entrega"),
          plural(fechados, "bairro fechado", "bairros fechados"),
        ]
          .filter(Boolean)
          .join(" · ")}
        action={<EmBreveButton variant="primario">+ Bairro</EmBreveButton>}
      />

      <div className="flex flex-wrap items-center gap-3">
        <span className="text-[12px] font-bold uppercase tracking-[0.6px] text-texto-secundario">Dias padrão dos bairros</span>
        {cidade.dias.length ? (
          <DayFlags dias={cidade.dias} apagado={cidade.status === "fechado"} />
        ) : (
          <span className="text-[14px] text-texto-secundario">sem regra da cidade</span>
        )}
      </div>

      <KpiGrid>
        <KpiCard label="Área liberada">
          <KpiNumber>{cidade.pct}%</KpiNumber>
          <ProgressBar value={cidade.pct} status={cidade.status} className="mt-2 h-1.5 w-full" />
          <KpiNote>
            {fmt(cidade.liberadas)} de {plural(cidade.ruasTotal, "rua liberada", "ruas liberadas")}
          </KpiNote>
        </KpiCard>
        <KpiCard label="Assinantes">
          <KpiNumber>{fmt(cidade.assinantes)}</KpiNumber>
          <KpiNote>{pct(cidade.assinantes, estado.assinantes)}% do estado</KpiNote>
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
          <KpiNote>{p ? `pico na ${diaNome(p.dia)} · ${fmt(cidade.entregas.total)} na semana` : "nenhuma entrega prevista"}</KpiNote>
        </KpiCard>
        <KpiCard label="Demanda fora da área" tone="atencao">
          <KpiNumber>—</KpiNumber>
          <KpiNote tone="atencao">fonte ainda não definida (Iota.Hub)</KpiNote>
        </KpiCard>
      </KpiGrid>

      <FiltroChips
        opcoes={chipOpcoes(
          cidade.bairros.map((b) => b.status),
          { todos: "Todos", liberado: "Liberados", parcial: "Parciais", fechado: "Fechados" },
        )}
      />

      <MapaFocoProvider>
        <div className="flex flex-col">
          {visao ? (
            <MapaTerritorio {...visao} rotulosLegenda={legenda} pontoLegenda="Bairro" />
          ) : (
            <Mapa
              areas={cidade.bairros.map((b) => ({ chave: b.slug, nome: b.nome, status: b.status, pct: b.pct, href: b.href }))}
              rotulosLegenda={legenda}
            />
          )}
          <MapaBusca itens={buscaCidade(cidade)} placeholder="Buscar bairro, rua ou CEP" dica="Clique num bairro para entrar nele" />
        </div>
      </MapaFocoProvider>

      <SectionCard
        id="bairros"
        title="Bairros"
        subtitle={cidade.zonas.length ? "Agrupados por zona" : undefined}
        action={
          <EmBreveButton variant="escuro-outline">
            <DownloadIcon />
            Exportar assinantes desta visão
          </EmBreveButton>
        }
      >
        <AreaTable
          colunas={[
            { label: "Bairro" },
            { label: "Zona" },
            { label: "Status" },
            { label: "% Liberada" },
            { label: "Dias" },
            { label: "Assinantes", align: "right" },
            { label: "Ações", align: "right", srOnly: true },
          ]}
          linhas={linhas}
          vazio={`Nenhum bairro cadastrado em ${cidade.nome}.`}
        />
      </SectionCard>
    </FiltroProvider>
  );
}
