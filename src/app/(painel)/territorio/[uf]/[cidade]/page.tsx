import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/dal";
import { pode } from "@/lib/auth/permissoes";
import { getCidade, getPoliticas, pico, topDias } from "@/lib/territorio/data";
import { AvisoPerfil, EstadoVazio } from "@/components/painel/estados";
import { MapaIcon } from "@/components/publicacoes/icons";
import { roleLabel } from "@/components/usuarios/ui";
import { EditarCidade } from "@/components/territorio/editar-cidade";
import { createClient } from "@/lib/supabase/server";
import { estadoEdicaoCidade } from "@/lib/rascunho/data";
import type { CidadeNode, EstadoNode } from "@/lib/territorio/data";
import type { PoliticaArea } from "@/lib/territorio/frete";
import { FreteCorte, KpiDiaFora } from "@/components/territorio/frete";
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
  chipOpcoes,
  nivelBrasil,
  nivelCidade,
  nivelEstado,
  opcoesBairros,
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
type SearchParams = PageProps<"/territorio/[uf]/[cidade]">["searchParams"];

/**
 * Figma "02c · Território — Cidade São Paulo" (2868:898). Primeira versão a partir
 * do padrão de 02a/02b: o frame não pôde ser lido no Figma ainda (limite do MCP).
 */
export default function TerritorioCidadePage({ params, searchParams }: PageProps<"/territorio/[uf]/[cidade]">) {
  return (
    <TerritorioMain>
      <Suspense fallback={<TerritorioSkeleton />}>
        <Cidade params={params} searchParams={searchParams} />
      </Suspense>
    </TerritorioMain>
  );
}

async function Cidade({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ uf, cidade: slug }, sp] = await Promise.all([params, searchParams]);
  const [user, r, politicas] = await Promise.all([requireUser(), getCidade(uf, slug), getPoliticas()]);
  if (!r) notFound();
  const { t, estado, cidade } = r;
  const podeEditar = pode(user, "editar");
  const editarHref = `${cidade.href}?editar=1`;

  const abertos = cidade.bairros.filter((b) => b.status !== "fechado").length;
  const fechados = cidade.bairros.length - abertos;
  const top = topDias(cidade.entregas, 2);
  const p = pico(cidade.entregas);
  const visao = await visaoCidade(cidade);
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
      <LevelBar niveis={[nivelBrasil(t), nivelEstado(t, estado), nivelCidade(estado, cidade)]} proximo="Bairro" opcoes={opcoesBairros(cidade)} />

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
        action={
          <div className="flex flex-wrap items-center gap-3">
            <EmBreveButton variant="escuro-outline">+ Bairro</EmBreveButton>
            {podeEditar && (
              <PillLink href={editarHref} variant="primario">
                Editar cidade
              </PillLink>
            )}
          </div>
        }
      />

      {!podeEditar && (
        <AvisoPerfil>
          Você está como <strong className="font-bold">{roleLabel(user.role)}</strong>: pode consultar áreas, dias e assinantes, mas não editar
          nem publicar.
        </AvisoPerfil>
      )}

      {podeEditar && sp.editar !== undefined && (
        <Suspense fallback={null}>
          <EdicaoCidade estado={estado} cidade={cidade} politicas={politicas} />
        </Suspense>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <span className="text-[12px] font-bold uppercase tracking-[0.6px] text-texto-secundario">Dias padrão dos bairros</span>
        {cidade.dias.length ? (
          <DayFlags dias={cidade.dias} apagado={cidade.status === "fechado"} />
        ) : (
          <span className="text-[14px] text-texto-secundario">sem regra da cidade</span>
        )}
      </div>
      <FreteCorte politicas={politicas} uf={cidade.uf} dias={cidade.dias} apagado={cidade.status === "fechado"} />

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
        <KpiDiaFora n={cidade.diaFora} />
      </KpiGrid>

      {cidade.status === "fechado" && cidade.ruasTotal > 0 && (
        <EstadoVazio
          moldura
          nivelTitulo="h2"
          icone={<MapaIcon className="size-7" />}
          titulo={`${cidade.nome} ainda não tem ruas liberadas`}
          acoes={
            <>
              <PillLink href="#bairros" variant="escuro-outline">
                Ver bairros
              </PillLink>
              {podeEditar && (
                <PillLink href={editarHref} variant="destaque">
                  Editar cidade
                </PillLink>
              )}
            </>
          }
        >
          {cidade.ruasTotal === 1 ? "A única rua aparece" : `As ${fmt(cidade.ruasTotal)} ruas aparecem`} no mapa em tom apagado.{" "}
          {!cidade.ativo
            ? "Elas só recebem entrega depois que a cidade for liberada."
            : podeEditar
              ? "Abra um bairro para liberar ele inteiro ou só algumas ruas."
              : "Quem libera ruas é a Gestão ou a Logística."}
        </EstadoVazio>
      )}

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
          <MapaBusca escopo={{ cidadeId: cidade.id }} placeholder="Buscar bairro, rua ou CEP" dica="Clique num bairro para entrar nele" />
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
          vazio={`Nenhum bairro cadastrado em ${cidade.nome}`}
        />
      </SectionCard>
    </FiltroProvider>
  );
}

/** Gaveta da cidade com o estado do rascunho (publicado + pendente) dela e dos bairros. */
async function EdicaoCidade({ estado, cidade, politicas }: { estado: EstadoNode; cidade: CidadeNode; politicas: PoliticaArea[] }) {
  const e = await estadoEdicaoCidade(await createClient(), cidade.id);
  if (!e) return null;
  return (
    <EditarCidade
      fecharHref={cidade.href}
      estadoAtivo={e.estadoAtivo}
      estadoNome={estado.nome}
      uf={cidade.uf}
      politicas={politicas.filter((p) => p.uf === cidade.uf)}
      cidade={{ id: cidade.id, nome: cidade.nome, assinantes: cidade.assinantes, rascunho: e.cidade.rascunho }}
      bairros={cidade.bairros
        .filter((b) => e.bairros.has(b.id))
        .map((b) => ({ id: b.id, nome: b.nome, assinantes: b.assinantes, ruas: b.ruasTotal, ...e.bairros.get(b.id)! }))}
    />
  );
}
