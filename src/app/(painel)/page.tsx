import { Suspense } from "react";
import { getPoliticas, getTerritorio, semanaAtual } from "@/lib/territorio/data";
import { freteDaUf, textoPrazo, textoValor } from "@/lib/territorio/frete";
import { montarAgenda, proximoCorte, type Agora } from "@/lib/inicio/agenda";
import { fmt, plural } from "@/lib/territorio/status";
import { AgendaEntregas, KpiProximoCorte } from "@/components/inicio/agenda";
import { AtencaoLista, ListaSkeleton, UltimasPublicacoes } from "@/components/inicio/atencao";
import { dataCurta } from "@/components/publicacoes/ui";
import { Busca } from "@/components/territorio/busca";
import { DayFlags } from "@/components/territorio/day-flags";
import { AreaTable, FiltroProvider, type Linha } from "@/components/territorio/filtro";
import { DownloadIcon } from "@/components/territorio/icons";
import { LevelBar } from "@/components/territorio/level-bar";
import { KpiGrid, NomeLink, Num, PctCell, TerritorioMain, TerritorioSkeleton, nivelBrasil, opcoesEstados } from "@/components/territorio/shared";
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

/**
 * Home do painel: o que sai nos próximos dias, até quando o pedido entra, o que
 * precisa de atenção e as áreas atendidas. Parte do Figma "02a · Território —
 * Brasil" (2868:361), sem o mapa ilustrativo.
 */
export default function TerritorioBrasilPage() {
  return (
    <TerritorioMain>
      <Suspense fallback={<TerritorioSkeleton />}>
        <Brasil />
      </Suspense>
    </TerritorioMain>
  );
}

const CIDADES_NA_HOME = 8;

function agoraSP(): Agora {
  const hora = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return { data: semanaAtual().hoje, hora: hora.format(new Date()) };
}

async function Brasil() {
  const [t, politicas] = await Promise.all([getTerritorio(), getPoliticas()]);
  const agora = agoraSP();
  const { brasil, estados } = t;
  const comEntrega = estados.filter((e) => e.status !== "fechado");
  const fechados = estados.length - comEntrega.length;
  const cidadesAtendidas = estados.filter((e) => e.ativo).flatMap((e) => e.cidades.filter((c) => c.ativo));
  const agenda = montarAgenda(t.proximos, politicas, agora, t.feriados);
  const entregas = t.proximos.reduce((s, d) => s + d.total, 0);
  const maiorDia = t.proximos.reduce((m, d) => (d.total > m.total ? d : m));
  const ufs = comEntrega.map((e) => e.sigla);

  const maiores = [...cidadesAtendidas].sort((a, b) => b.assinantes - a.assinantes || a.nome.localeCompare(b.nome, "pt-BR")).slice(0, CIDADES_NA_HOME);
  const linhasCidades: Linha[] = maiores.map((c) => ({
    key: String(c.id),
    status: c.status,
    celulas: [
      <span key="n">
        <NomeLink href={c.href} nome={c.nome} /> <span className="text-texto-secundario">{c.uf}</span>
      </span>,
      <DayFlags key="d" dias={c.dias} compact />,
      <PctCell key="p" pct={c.pct} status={c.status} />,
      <Num key="a" n={fmt(c.assinantes)} muted={c.assinantes === 0} />,
      <span key="f" className={c.diaFora ? "font-bold text-atencao-texto" : "text-[#9A9A9A]"}>
        {fmt(c.diaFora)}
      </span>,
    ],
  }));

  const linhas: Linha[] = estados.map((e) => {
    const fechado = e.status === "fechado";
    const frete = freteDaUf(politicas, e.sigla);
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
        <span key="f" className="whitespace-nowrap">
          {textoValor(frete.valores) ?? "—"}
          {frete.prazos.length > 0 && <span className="text-texto-secundario"> · {textoPrazo(frete.prazos)}</span>}
        </span>,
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
        opcoes={opcoesEstados(t)}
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
          ...(fechados ? [plural(fechados, "estado fechado", "estados fechados")] : []),
        ].join(" · ")}
      />

      <Busca escopo={{}} placeholder="Buscar estado, cidade, bairro, rua ou CEP" />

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
        <KpiCard label="Entregas em 7 dias">
          <KpiNumber>{fmt(entregas)}</KpiNumber>
          <KpiNote>{maiorDia.total ? `maior dia: ${dataCurta(maiorDia.data)} · ${fmt(maiorDia.total)}` : "nenhuma entrega prevista"}</KpiNote>
        </KpiCard>
        <KpiProximoCorte corte={proximoCorte(politicas, agora, t.feriados)} hoje={agora.data} />
      </KpiGrid>

      <div className="grid grid-cols-1 items-start gap-[22px] xl:grid-cols-[minmax(0,1fr)_330px]">
        <SectionCard
          id="entregas"
          title="Próximas entregas"
          subtitle="Previsão pelas assinaturas ativas com rua no cadastro e pelos feriados da VTEX"
        >
          <AgendaEntregas agenda={agenda} ufs={ufs} hoje={agora.data} />
        </SectionCard>
        <SectionCard id="atencao" title="Precisa de atenção" subtitle="Assinaturas ativas e dados da VTEX">
          <Suspense fallback={<ListaSkeleton linhas={4} />}>
            <AtencaoLista />
          </Suspense>
        </SectionCard>
      </div>

      <SectionCard
        id="cidades"
        title="Cidades com mais assinantes"
        subtitle={
          cidadesAtendidas.length > maiores.length
            ? `${maiores.length} de ${fmt(cidadesAtendidas.length)} cidades atendidas`
            : plural(cidadesAtendidas.length, "cidade atendida", "cidades atendidas")
        }
      >
        <AreaTable
          colunas={[
            { label: "Cidade" },
            { label: "Dias de entrega" },
            { label: "% Liberada" },
            { label: "Assinantes", align: "right" },
            { label: "Dia fora", align: "right" },
          ]}
          linhas={linhasCidades}
          vazio="Nenhuma cidade atendida"
        />
      </SectionCard>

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
            { label: "Frete e prazo" },
            { label: "Ações", align: "right", srOnly: true },
          ]}
          linhas={linhas}
          vazio="Nenhum estado cadastrado"
        />
      </SectionCard>

      <SectionCard
        id="publicacoes"
        title="Últimas publicações"
        action={
          <PillLink href="/publicacoes" variant="neutro">
            Ver todas
          </PillLink>
        }
      >
        <Suspense fallback={<ListaSkeleton />}>
          <UltimasPublicacoes />
        </Suspense>
      </SectionCard>
    </FiltroProvider>
  );
}
