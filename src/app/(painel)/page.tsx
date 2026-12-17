import { Suspense } from "react";
import { getTerritorio, pico } from "@/lib/territorio/data";
import { diaNome, fmt, plural } from "@/lib/territorio/status";
import { AreaTable, FiltroChips, FiltroProvider, type Linha } from "@/components/territorio/filtro";
import { DownloadIcon } from "@/components/territorio/icons";
import { LevelBar } from "@/components/territorio/level-bar";
import { Mapa } from "@/components/territorio/mapa";
import {
  KpiGrid,
  MapaBusca,
  NomeLink,
  Num,
  PctCell,
  TerritorioMain,
  TerritorioSkeleton,
  buscaBrasil,
  chipOpcoes,
  nivelBrasil,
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

/** Figma "02a · Território — Brasil" (2868:361). */
export default function TerritorioBrasilPage() {
  return (
    <TerritorioMain>
      <Suspense fallback={<TerritorioSkeleton />}>
        <Brasil />
      </Suspense>
    </TerritorioMain>
  );
}

async function Brasil() {
  const t = await getTerritorio();
  const { brasil, estados } = t;
  const comEntrega = estados.filter((e) => e.status !== "fechado");
  const fechados = estados.length - comEntrega.length;
  const cidadesAtendidas = estados.filter((e) => e.ativo).flatMap((e) => e.cidades.filter((c) => c.ativo));
  const p = pico(brasil.entregas);

  const linhas: Linha[] = estados.map((e) => {
    const fechado = e.status === "fechado";
    const ativas = e.cidades.filter((c) => c.status !== "fechado").length;
    return {
      key: e.sigla,
      status: e.status,
      celulas: [
        <NomeLink key="n" href={e.href} nome={e.nome} fechado={fechado} />,
        <StatusTag key="s" status={e.status} />,
        <PctCell key="p" pct={e.pct} status={e.status} />,
        fechado && e.cidades.length === 0 ? (
          <Num key="c" n={0} muted />
        ) : (
          <span key="c">
            <strong className="font-bold text-verde">{ativas}</strong>
            <span className="text-texto-secundario"> / {e.cidades.length}</span>
          </span>
        ),
        <Num key="a" n={fmt(e.assinantes)} muted={e.assinantes === 0} />,
        e.cidades.length > 0 ? (
          <PillLink key="x" href={e.href} variant="neutro">
            Abrir
          </PillLink>
        ) : (
          <EmBreveButton key="x" variant="neutro" muted>
            + Cidade
          </EmBreveButton>
        ),
      ],
    };
  });

  return (
    <FiltroProvider>
      <LevelBar
        niveis={[nivelBrasil(t)]}
        proximo="Estado"
        acoes={
          <>
            <EmBreveButton variant="destaque">+ Estado</EmBreveButton>
            <EmBreveButton variant="destaque">+ Cidade</EmBreveButton>
          </>
        }
      />

      <PageHead
        title="Brasil"
        tag={<StatusTag status={brasil.status} />}
        description={[
          plural(comEntrega.length, "estado com entrega", "estados com entrega"),
          plural(cidadesAtendidas.length, "cidade atendida", "cidades atendidas"),
          plural(fechados, "estado fechado", "estados fechados"),
        ].join(" · ")}
      />

      <KpiGrid>
        <KpiCard label="Área liberada">
          <KpiNumber>{brasil.pct}%</KpiNumber>
          <ProgressBar value={brasil.pct} status={brasil.status} className="mt-2 h-1.5 w-full" />
          <KpiNote>nas {plural(cidadesAtendidas.length, "cidade atendida", "cidades atendidas")}</KpiNote>
        </KpiCard>
        <KpiCard label="Assinantes">
          <KpiNumber>{fmt(brasil.assinantes)}</KpiNumber>
          <KpiNote>assinaturas ativas</KpiNote>
        </KpiCard>
        <KpiCard label="Entregas na semana">
          <KpiNumber>{fmt(brasil.entregas.total)}</KpiNumber>
          <KpiNote>{p ? `pico na ${diaNome(p.dia)} · ${fmt(p.total)}` : "nenhuma entrega prevista"}</KpiNote>
        </KpiCard>
        <KpiCard label="Demanda fora da área" tone="atencao">
          <KpiNumber>—</KpiNumber>
          <KpiNote tone="atencao">consultas de CEP sem cobertura: fonte ainda não definida (Iota.Hub)</KpiNote>
        </KpiCard>
      </KpiGrid>

      <FiltroChips
        opcoes={chipOpcoes(
          estados.map((e) => e.status),
          { todos: "Todos", liberado: "Liberados", parcial: "Parciais", fechado: "Fechados" },
        )}
      />

      <div className="flex flex-col">
        <Mapa
          mapa="brasil"
          areas={estados.map((e) => ({ chave: e.sigla, nome: e.nome, status: e.status, pct: e.pct, href: e.href }))}
          rotulosLegenda={{ liberado: "Liberado", parcial: "Parcial", fechado: "Fechado" }}
          pontoLegenda="Cidade atendida"
        />
        <MapaBusca
          itens={buscaBrasil(t)}
          placeholder="Buscar estado, cidade, bairro ou CEP"
          dica="Clique num estado para entrar nele"
        />
      </div>

      <SectionCard
        id="estados"
        title="Estados"
        subtitle="Com entrega e fechados"
        action={
          <EmBreveButton variant="escuro-outline">
            <DownloadIcon />
            Exportar assinantes desta visão
          </EmBreveButton>
        }
      >
        <AreaTable
          colunas={[
            { label: "Estado" },
            { label: "Status" },
            { label: "% Liberada" },
            { label: "Cidades", align: "right" },
            { label: "Assinantes", align: "right" },
            { label: "Ações", align: "right", srOnly: true },
          ]}
          linhas={linhas}
          vazio="Nenhum estado cadastrado."
        />
      </SectionCard>
    </FiltroProvider>
  );
}
