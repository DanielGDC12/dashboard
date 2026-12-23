import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/dal";
import { pode } from "@/lib/auth/permissoes";
import { getBairro, getPoliticas, notaFeriados, pico, topDias } from "@/lib/territorio/data";
import { AvisoPerfil, EstadoVazio } from "@/components/painel/estados";
import { MapaIcon } from "@/components/publicacoes/icons";
import { roleLabel } from "@/components/usuarios/ui";
import { FreteCorte } from "@/components/territorio/frete";
import { diaCurto, diaNome, fmt, formatCep, pct, plural } from "@/lib/territorio/status";
import { DayFlags } from "@/components/territorio/day-flags";
import { AreaTable, FiltroChips, FiltroProvider, type Linha } from "@/components/territorio/filtro";
import { DownloadIcon } from "@/components/territorio/icons";
import { LevelBar } from "@/components/territorio/level-bar";
import { Mapa } from "@/components/territorio/mapa";
import { MapaTerritorio } from "@/components/territorio/mapa-territorio";
import { MapaFocoProvider } from "@/components/territorio/mapa-foco";
import { visaoBairro } from "@/lib/mapa/visao";
import { VtexCelula } from "@/components/territorio/vtex";
import { EditarArea } from "@/components/territorio/editar-area";
import { createClient } from "@/lib/supabase/server";
import { estadoEdicaoBairro } from "@/lib/rascunho/data";
import type { BairroNode, CidadeNode } from "@/lib/territorio/data";
import type { PoliticaArea } from "@/lib/territorio/frete";
import {
  KpiGrid,
  MapaBusca,
  Num,
  TerritorioMain,
  TerritorioSkeleton,
  chipOpcoes,
  nivelBairro,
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
  PropriaTag,
  ProgressBar,
  SectionCard,
  StatusTag,
} from "@/components/territorio/ui";

type Params = PageProps<"/territorio/[uf]/[cidade]/[bairro]">["params"];
type SearchParams = PageProps<"/territorio/[uf]/[cidade]/[bairro]">["searchParams"];

/**
 * Figma "03 · Território — Bairro Pinheiros" (2868:1398): dias do bairro,
 * mapa e ruas (com regra própria e os dias na VTEX). A edição abre na gaveta (04).
 */
export default function TerritorioBairroPage({ params, searchParams }: PageProps<"/territorio/[uf]/[cidade]/[bairro]">) {
  return (
    <TerritorioMain>
      <Suspense fallback={<TerritorioSkeleton />}>
        <Bairro params={params} searchParams={searchParams} />
      </Suspense>
    </TerritorioMain>
  );
}

async function Bairro({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ uf, cidade: cidadeSlug, bairro: slug }, sp] = await Promise.all([params, searchParams]);
  const [user, r, politicas] = await Promise.all([requireUser(), getBairro(uf, cidadeSlug, slug), getPoliticas()]);
  const podeEditar = pode(user, "editar");
  const editando = podeEditar && sp.editar !== undefined;
  if (!r) notFound();
  const { t, estado, cidade, bairro } = r;

  const fechado = bairro.status === "fechado";
  // todos os dias com entrega, na ordem da semana
  const porDia = topDias(bairro.entregas, 7).sort((a, b) => a.dia - b.dia);
  const p = pico(bairro.entregas);
  const visao = visaoBairro(cidade, bairro);

  const linhas: Linha[] = bairro.ruas.map((rua) => {
    const status = rua.liberada ? "liberado" : "fechado";
    return {
      key: String(rua.id),
      anchorId: `rua-${rua.id}`,
      status,
      propria: rua.propria,
      celulas: [
        <span key="n" className={`text-[15px] ${rua.liberada ? "text-grafite" : "text-desabilitado-texto"}`}>
          {rua.logradouro}
        </span>,
        <span key="c" className="font-mono text-[12.5px] font-medium text-grafite">
          {formatCep(rua.cep)}
        </span>,
        <StatusTag key="s" status={status} genero="f" />,
        <VtexCelula key="v" liberada={rua.liberada} dias={rua.dias} vtexDias={rua.vtexDias} />,
        <DayFlags key="d" dias={rua.dias} propria={rua.propria} compact soLigados apagado={!rua.liberada} />,
        <Num key="a" n={fmt(rua.assinantes)} muted={rua.assinantes === 0} />,
        rua.propria ? <PropriaTag key="x" /> : <span key="x" />,
      ],
    };
  });

  return (
    <FiltroProvider>
      <LevelBar niveis={[nivelBrasil(t), nivelEstado(t, estado), nivelCidade(estado, cidade), nivelBairro(cidade, bairro)]} />

      <PageHead
        title={bairro.nome}
        tag={<StatusTag status={bairro.status} />}
        description={[
          "Bairro",
          bairro.zona?.nome,
          `${cidade.nome} — ${cidade.uf}`,
          plural(bairro.ruasTotal, "rua", "ruas"),
        ]
          .filter(Boolean)
          .join(" · ")}
        action={
          podeEditar ? (
            <PillLink href={`${bairro.href}?editar=1`} variant="primario">
              Editar área
            </PillLink>
          ) : undefined
        }
      />

      {!podeEditar && (
        <AvisoPerfil>
          Você está como <strong className="font-bold">{roleLabel(user.role)}</strong>: pode consultar áreas, dias e assinantes, mas não editar
          nem publicar.
        </AvisoPerfil>
      )}

      {editando && (
        <Suspense fallback={null}>
          <EdicaoBairro cidade={cidade} bairro={bairro} politicas={politicas} />
        </Suspense>
      )}

      <section aria-labelledby="dias-bairro" className="flex flex-col gap-3 rounded-[10px] border border-borda bg-white p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="dias-bairro" className="text-[18px] font-semibold text-grafite">
            Dias de entrega do bairro
          </h2>
          <span className="text-[13px] text-texto-secundario">
            {bairro.diasOrigem === "BAIRRO"
              ? "regra do bairro"
              : bairro.diasOrigem === "CIDADE"
                ? `herdado de ${cidade.nome}`
                : "sem regra vigente"}
          </span>
        </div>
        <DayFlags dias={bairro.dias} apagado={fechado} />
        <FreteCorte politicas={politicas} uf={cidade.uf} dias={bairro.dias} apagado={fechado} />
        {bairro.ruasPropria > 0 && (
          <p className="rounded-[10px] border-l-4 border-limao bg-limao-claro px-4 py-2.5 text-[14px] leading-[1.45] text-grafite">
            Mudar os dias do bairro não altera ruas com regra própria (
            {plural(bairro.ruasPropria, "rua", "ruas")} neste bairro).
          </p>
        )}
      </section>

      <KpiGrid>
        <KpiCard label="Área liberada">
          <KpiNumber>{bairro.pct}%</KpiNumber>
          <ProgressBar value={bairro.pct} status={bairro.status} className="mt-2 h-1.5 w-full" />
          <KpiNote>
            {fmt(bairro.liberadas)} de {plural(bairro.ruasTotal, "rua liberada", "ruas liberadas")}
          </KpiNote>
        </KpiCard>
        <KpiCard label="Assinantes">
          <KpiNumber>{fmt(bairro.assinantes)}</KpiNumber>
          <KpiNote>{pct(bairro.assinantes, cidade.assinantes)}% da cidade</KpiNote>
          {bairro.diaFora > 0 && (
            <KpiNote tone="atencao">
              {plural(bairro.diaFora, "com dia fora dos dias da rua", "com dia fora dos dias da rua")}
            </KpiNote>
          )}
        </KpiCard>
        <KpiCard label="Entregas por dia">
          {porDia.length ? (
            <p className="text-[15px] leading-[25.5px] text-grafite">
              {porDia.map((d, i) => (
                <span key={d.dia}>
                  {i > 0 && " · "}
                  <strong className="font-bold">{diaCurto(d.dia)}</strong> {fmt(d.total)}
                </span>
              ))}
            </p>
          ) : (
            <KpiNumber>0</KpiNumber>
          )}
          <KpiNote>{p ? `pico na ${diaNome(p.dia)} · ${fmt(bairro.entregas.total)} na semana${notaFeriados(r.t)}` : `nenhuma entrega prevista${notaFeriados(r.t)}`}</KpiNote>
        </KpiCard>
        <KpiCard label="Regra própria" tone="regra">
          <KpiNumber>{fmt(bairro.ruasPropria)}</KpiNumber>
          <KpiNote>{bairro.ruasPropria === 1 ? "rua com dias diferentes do bairro" : "ruas com dias diferentes do bairro"}</KpiNote>
        </KpiCard>
      </KpiGrid>

      {fechado && bairro.ruasTotal > 0 && (
        <EstadoVazio
          moldura
          nivelTitulo="h2"
          icone={<MapaIcon className="size-7" />}
          titulo={`${bairro.nome} ainda não tem ruas liberadas`}
          acoes={
            <>
              <PillLink href="#ruas" variant="escuro-outline">
                Ver ruas
              </PillLink>
              {podeEditar && (
                <PillLink href={`${bairro.href}?editar=1`} variant="destaque">
                  Editar área
                </PillLink>
              )}
            </>
          }
        >
          {bairro.ruasTotal === 1 ? "A única rua aparece" : `As ${fmt(bairro.ruasTotal)} ruas aparecem`} no mapa em tom apagado.{" "}
          {!cidade.ativo
            ? `Elas só recebem entrega depois que ${cidade.nome} for liberada.`
            : podeEditar
              ? "Libere o bairro inteiro ou escolha ruas na lista."
              : "Quem libera ruas é a Gestão ou a Logística."}
        </EstadoVazio>
      )}

      <FiltroChips
        opcoes={chipOpcoes(
          bairro.ruas.map((r) => (r.liberada ? "liberado" : "fechado")),
          { todos: "Todas", liberado: "Liberadas", fechado: "Fechadas" },
          { key: "propria", label: "Regra própria", count: bairro.ruasPropria },
        )}
      />

      <MapaFocoProvider>
        <div className="flex flex-col">
          {visao ? (
            <MapaTerritorio {...visao} rotulosLegenda={{ liberado: "Liberada", parcial: "Parcial", fechado: "Fechada" }} />
          ) : (
            <Mapa
              areas={bairro.ruas.map((r) => ({
                chave: String(r.id),
                nome: r.logradouro,
                status: r.liberada ? "liberado" : "fechado",
                pct: r.liberada ? 100 : 0,
                href: `#rua-${r.id}`,
                valor: r.liberada ? (r.propria ? "regra própria" : "liberada") : "fechada",
              }))}
              rotulosLegenda={{ liberado: "Liberada", parcial: "Parcial", fechado: "Fechada" }}
            />
          )}
          <MapaBusca escopo={{ bairroId: bairro.id }} placeholder="Buscar rua ou CEP" dica="Clique numa rua para ver na lista" />
        </div>
      </MapaFocoProvider>

      <SectionCard
        id="ruas"
        title="Ruas e CEPs"
        subtitle="Ruas com regra própria mantêm os próprios dias"
        action={
          <EmBreveButton variant="escuro-outline">
            <DownloadIcon />
            Exportar assinantes desta visão
          </EmBreveButton>
        }
      >
        <AreaTable
          colunas={[
            { label: "Rua" },
            { label: "CEP" },
            { label: "Status" },
            { label: "VTEX" },
            { label: "Dias" },
            { label: "Assinantes", align: "right" },
            { label: "Regra", srOnly: true },
          ]}
          linhas={linhas}
          vazio="Nenhuma rua cadastrada neste bairro"
        />
      </SectionCard>
    </FiltroProvider>
  );
}

/** Figma "04 · Edição de área": gaveta com o estado do rascunho (publicado + pendente). */
async function EdicaoBairro({ cidade, bairro, politicas }: { cidade: CidadeNode; bairro: BairroNode; politicas: PoliticaArea[] }) {
  const supabase = await createClient();
  const e = await estadoEdicaoBairro(supabase, cidade.id, bairro.id);
  if (!e) return null;
  return (
    <EditarArea
      fecharHref={bairro.href}
      cidadeAtiva={e.cidadeAtiva}
      cidadeNome={cidade.nome}
      diasCidade={e.diasCidade}
      politicas={politicas.filter((p) => p.uf === cidade.uf)}
      bairro={{
        id: bairro.id,
        nome: bairro.nome,
        assinantes: bairro.assinantes,
        publicado: e.bairro.publicado,
        rascunho: e.bairro.rascunho,
      }}
      ruas={bairro.ruas
        .filter((r) => e.ruas.has(r.id))
        .map((r) => {
          const x = e.ruas.get(r.id)!;
          return { id: r.id, logradouro: r.logradouro, cep: r.cep, assinantes: r.assinantes, publicado: x.publicado, rascunho: x.rascunho };
        })}
    />
  );
}
