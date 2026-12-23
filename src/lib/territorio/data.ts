import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/dal";
import { pct, slugify, statusFrom, type AreaStatus } from "./status";
import { diaIso, entregasNoPeriodo, somarDias, type EntregaBase, type Janelas } from "@/lib/assinaturas/entregas";
import { getFeriados } from "@/lib/feriados/data";
import type { Feriados } from "@/lib/feriados/feriados";
import type { EntregasDoDia } from "@/lib/inicio/agenda";
import type { PoliticaArea } from "./frete";

/*
 * Camada de dados do Território (DER Iota.Hub, Supabase).
 *
 * Lê com a sessão do usuário (RLS: public.is_allowed_user()). Com o território
 * real (~123 mil ruas, migration 20261222120000), as contagens vêm agregadas
 * por bairro do banco (RPC territorio_bairros) e as ruas só são lidas na página
 * do bairro (RPC territorio_ruas). As entregas da semana continuam em TS, a
 * partir dos ciclos das assinaturas ativas e das janelas das políticas de envio.
 */

export type Entregas = {
  total: number;
  /** índice 0 = segunda … 6 = domingo (ISO) */
  porDia: number[];
};

type Agregado = {
  id: number;
  nome: string;
  /** status cadastrado (ATIVO/INATIVO) */
  ativo: boolean;
  status: AreaStatus;
  pct: number;
  /** ruas com ativa_efetiva */
  liberadas: number;
  ruasTotal: number;
  assinantes: number;
  /** assinaturas ativas com dia fora dos dias da rua (liberada) */
  diaFora: number;
  entregas: Entregas;
  href: string;
};

export type RuaNode = {
  id: number;
  logradouro: string;
  cep: string;
  liberada: boolean;
  dias: number[];
  /** dias vêm de regra própria da rua (nivel_origem = RUA) */
  propria: boolean;
  assinantes: number;
  diaFora: number;
  /** dias de entrega do CEP nas políticas ativas da VTEX (da UF da rua) */
  vtexDias: number[];
  /** logradouros do CNEFE no CEP (o nome é o que tem mais endereços) */
  logradouros: number;
  /** ponto médio do CEP (CNEFE): [lng, lat] */
  ponto: [number, number] | null;
};

export type BairroNode = Agregado & {
  slug: string;
  zona: { id: number; nome: string } | null;
  dias: number[];
  /** de onde vêm os dias do bairro */
  diasOrigem: "BAIRRO" | "CIDADE" | null;
  /** só preenchido por getBairro (as ruas não vêm na árvore) */
  ruas: RuaNode[];
  ruasPropria: number;
};

export type CidadeNode = Agregado & {
  slug: string;
  ibge: string;
  uf: string;
  estadoNome: string;
  dias: number[];
  zonas: { id: number; nome: string }[];
  bairros: BairroNode[];
};

export type EstadoNode = Agregado & {
  sigla: string;
  cidades: CidadeNode[];
  /** ruas das cidades ativas — base do % do estado ("nas N cidades atendidas") */
  ruasAtendidas: number;
};

export type Territorio = {
  estados: EstadoNode[];
  brasil: Omit<Agregado, "id" | "ativo"> & { ruasAtendidas: number };
  semana: { inicio: string; fim: string };
  /** entregas previstas de hoje até daqui a 6 dias, por data e UF */
  proximos: EntregasDoDia[];
  /** feriados cadastrados na VTEX: já considerados nas entregas previstas */
  feriados: Feriados;
};

// ---------------------------------------------------------------------------
// Datas (America/Sao_Paulo)
// ---------------------------------------------------------------------------
function hojeSP() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

export function semanaAtual() {
  const hoje = hojeSP();
  const inicio = somarDias(hoje, 1 - diaIso(hoje));
  return { hoje, inicio, fim: somarDias(inicio, 6) };
}

// ---------------------------------------------------------------------------
// Leitura paginada (PostgREST devolve no máximo `max_rows` = 1000 por chamada)
// ---------------------------------------------------------------------------
const PAGE = 1000;

type PageResult = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;

async function fetchAll<T>(label: string, page: (from: number, to: number) => PageResult) {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(`[territorio] ${label}: ${error.message}`);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGE) return out;
  }
}

export type EstadoRow = { id: number; nome: string; sigla: string; status: "ATIVO" | "INATIVO" };
export type CidadeRow = { id: number; estado_id: number; nome: string; codigo_ibge: string; status: "ATIVO" | "INATIVO" };
export type ZonaRow = { id: number; cidade_id: number; nome: string };
/** Uma linha por bairro (RPC territorio_bairros). */
export type BairroAgregadoRow = {
  bairro_id: number;
  cidade_id: number;
  zona_id: number | null;
  nome: string;
  status: "ATIVO" | "INATIVO";
  ruas: number;
  liberadas: number;
  ruas_propria: number;
  assinantes: number;
  dia_fora: number;
};
/** RPC territorio_ruas */
export type RuaRow = {
  rua_id: number;
  logradouro: string;
  cep: string;
  logradouros: number | null;
  nivel_origem: "CIDADE" | "BAIRRO" | "RUA" | null;
  dias: number[] | null;
  ativa_efetiva: boolean;
  vtex_dias: number[] | null;
  assinantes: number;
  dia_fora: number;
  latitude: number | string | null;
  longitude: number | string | null;
};
export type RegraRow = {
  nivel: "CIDADE" | "BAIRRO" | "RUA";
  cidade_id: number | null;
  bairro_id: number | null;
  regra_entrega_dia: { dia_semana: number }[];
};
/** Assinatura ativa: só o bairro da rua, plano e ciclos (sem dados pessoais nem pedidos). */
export type AssinaturaRow = EntregaBase & { rua_id: number | null; rua: { bairro_id: number } | null };

const novaEntrega = (): Entregas => ({ total: 0, porDia: [0, 0, 0, 0, 0, 0, 0] });
function somaEntregas(alvo: Entregas, e: Entregas) {
  alvo.total += e.total;
  e.porDia.forEach((n, i) => (alvo.porDia[i] += n));
}

export type TerritorioRows = {
  estados: EstadoRow[];
  cidades: CidadeRow[];
  zonas: ZonaRow[];
  bairros: BairroAgregadoRow[];
  regras: RegraRow[];
  assinaturas: AssinaturaRow[];
  politicas: PoliticaArea[];
  feriados: Feriados;
};

/**
 * Carrega e agrega o território inteiro. `cache` = uma leitura por request,
 * compartilhada entre header, página e busca.
 */
export const getTerritorio = cache(async (): Promise<Territorio> => {
  await requireUser();
  const supabase = await createClient();
  const semana = semanaAtual();
  const { hoje } = semana;

  const [estados, cidades, zonas, bairros, regras, assinaturas, politicas, { feriados }] = await Promise.all([
    fetchAll<EstadoRow>("estado", (a, b) =>
      supabase.from("estado").select("id, nome, sigla, status").order("nome").range(a, b),
    ),
    fetchAll<CidadeRow>("cidade", (a, b) =>
      supabase.from("cidade").select("id, estado_id, nome, codigo_ibge, status").order("nome").range(a, b),
    ),
    fetchAll<ZonaRow>("zona", (a, b) => supabase.from("zona").select("id, cidade_id, nome").order("nome").range(a, b)),
    fetchAll<BairroAgregadoRow>("territorio_bairros", (a, b) => supabase.rpc("territorio_bairros").range(a, b)),
    fetchAll<RegraRow>("regra_entrega", (a, b) =>
      supabase
        .from("regra_entrega")
        .select("nivel, cidade_id, bairro_id, regra_entrega_dia(dia_semana)")
        .in("nivel", ["CIDADE", "BAIRRO"])
        .lte("vigencia_inicio", hoje)
        .or(`vigencia_fim.is.null,vigencia_fim.gt.${hoje}`)
        .order("id")
        .range(a, b),
    ),
    fetchAll<AssinaturaRow>("assinatura", (a, b) =>
      supabase
        .from("assinatura")
        .select("rua_id, periodicidade, intervalo, proximo_ciclo, ultimo_ciclo, pula_proximo, dia_entrega, rua!inner(bairro_id)")
        .eq("status", "ATIVA")
        .not("rua_id", "is", null)
        .order("id")
        .range(a, b),
    ),
    getPoliticas(),
    getFeriados(),
  ]);

  return montarTerritorio({ estados, cidades, zonas, bairros, regras, assinaturas, politicas, feriados }, semana);
});

/** Agregação pura (sem I/O): linhas do banco → árvore Brasil › Estado › Cidade › Bairro › Rua. */
export function montarTerritorio(rows: TerritorioRows, semana: { hoje: string; inicio: string; fim: string }): Territorio {
  const { estados, cidades, zonas, bairros, regras, assinaturas, politicas, feriados } = rows;
  const { hoje, inicio, fim } = semana;

  // ---- janelas de envio por UF (dia de entrega → dia da janela) e UF de cada bairro
  const janelasPorUf = new Map<string, Janelas>();
  for (const p of politicas) {
    if (!p.janelaDia) continue;
    const j = janelasPorUf.get(p.uf) ?? new Map();
    j.set(p.dia, { dia: p.janelaDia, sabado: p.sabado, feriado: p.entregaFeriado });
    janelasPorUf.set(p.uf, j);
  }
  const siglaPorEstado = new Map(estados.map((e) => [e.id, e.sigla]));
  const ufPorCidade = new Map(cidades.map((c) => [c.id, siglaPorEstado.get(c.estado_id)]));
  const ufPorBairro = new Map(bairros.map((b) => [b.bairro_id, ufPorCidade.get(b.cidade_id)]));

  // ---- entregas por bairro (semana) e por data (próximos 7 dias): ciclos previstos
  //      pela frequência do plano, na data em que são entregues
  const proximos: EntregasDoDia[] = Array.from({ length: 7 }, (_, i) => ({ data: somarDias(hoje, i), total: 0, porUf: {} }));
  const proximoPorData = new Map(proximos.map((d) => [d.data, d]));
  const ultimoDia = proximos[6].data;
  const entregasPorBairro = new Map<number, Entregas>();
  for (const a of assinaturas) {
    const bairroId = a.rua?.bairro_id;
    if (bairroId == null) continue;
    const uf = ufPorBairro.get(bairroId);
    for (const data of entregasNoPeriodo(a, inicio, ultimoDia, uf ? janelasPorUf.get(uf) : undefined, feriados)) {
      const prox = proximoPorData.get(data);
      if (prox && uf) {
        prox.total += 1;
        prox.porUf[uf] = (prox.porUf[uf] ?? 0) + 1;
      }
      if (data > fim) continue;
      const e = entregasPorBairro.get(bairroId) ?? novaEntrega();
      e.total += 1;
      e.porDia[diaIso(data) - 1] += 1;
      entregasPorBairro.set(bairroId, e);
    }
  }

  // ---- regras vigentes (dias) por cidade e bairro
  const diasCidade = new Map<number, number[]>();
  const diasBairro = new Map<number, number[]>();
  for (const r of regras) {
    const dias = r.regra_entrega_dia.map((d) => d.dia_semana).sort((x, y) => x - y);
    if (r.nivel === "CIDADE" && r.cidade_id != null) diasCidade.set(r.cidade_id, dias);
    if (r.nivel === "BAIRRO" && r.bairro_id != null) diasBairro.set(r.bairro_id, dias);
  }

  const bairrosPorCidade = groupBy(bairros, (b) => b.cidade_id);
  const zonasPorCidade = groupBy(zonas, (z) => z.cidade_id);
  const cidadesPorEstado = groupBy(cidades, (c) => c.estado_id);
  const zonaById = new Map(zonas.map((z) => [z.id, z]));

  const brasilEntregas = novaEntrega();
  let brLiberadas = 0;
  let brRuas = 0;
  let brAtendidas = 0;
  let brAssinantes = 0;
  let brDiaFora = 0;

  const estadoNodes: EstadoNode[] = estados.map((e) => {
    const uf = e.sigla.toLowerCase();
    const estAtivo = e.status === "ATIVO";
    const estEntregas = novaEntrega();
    let estLiberadas = 0;
    let estRuas = 0;
    let estAtendidas = 0;
    let estAssinantes = 0;
    let estDiaFora = 0;

    const cidadeNodes: CidadeNode[] = (cidadesPorEstado.get(e.id) ?? []).map((c) => {
      const slug = slugify(c.nome);
      const cidHref = `/territorio/${uf}/${slug}`;
      const cidAtiva = c.status === "ATIVO";
      const cidEntregas = novaEntrega();
      let cidLiberadas = 0;
      let cidRuas = 0;
      let cidAssinantes = 0;
      let cidDiaFora = 0;

      const bairroNodes: BairroNode[] = (bairrosPorCidade.get(c.id) ?? []).map((b) => {
        const bSlug = slugify(b.nome);
        const bEntregas = entregasPorBairro.get(b.bairro_id) ?? novaEntrega();
        const ativo = b.status === "ATIVO";
        const proprio = diasBairro.get(b.bairro_id);
        const herdado = diasCidade.get(c.id);
        cidLiberadas += b.liberadas;
        cidRuas += b.ruas;
        cidAssinantes += b.assinantes;
        cidDiaFora += b.dia_fora;
        somaEntregas(cidEntregas, bEntregas);
        const zona = b.zona_id != null ? zonaById.get(b.zona_id) : undefined;
        return {
          id: b.bairro_id,
          nome: b.nome,
          slug: bSlug,
          href: `${cidHref}/${bSlug}`,
          ativo,
          status: statusFrom(ativo && cidAtiva && estAtivo, b.liberadas, b.ruas),
          pct: pct(b.liberadas, b.ruas),
          liberadas: b.liberadas,
          ruasTotal: b.ruas,
          assinantes: b.assinantes,
          diaFora: b.dia_fora,
          entregas: bEntregas,
          zona: zona ? { id: zona.id, nome: zona.nome } : null,
          dias: proprio ?? herdado ?? [],
          diasOrigem: proprio ? "BAIRRO" : herdado ? "CIDADE" : null,
          ruas: [],
          ruasPropria: b.ruas_propria,
        };
      });

      estRuas += cidRuas;
      estAssinantes += cidAssinantes;
      estDiaFora += cidDiaFora;
      somaEntregas(estEntregas, cidEntregas);
      if (cidAtiva) {
        estLiberadas += cidLiberadas;
        estAtendidas += cidRuas;
      }

      return {
        id: c.id,
        nome: c.nome,
        slug,
        ibge: c.codigo_ibge,
        uf: e.sigla,
        estadoNome: e.nome,
        href: cidHref,
        ativo: cidAtiva,
        status: statusFrom(cidAtiva && estAtivo, cidLiberadas, cidRuas),
        pct: pct(cidLiberadas, cidRuas),
        liberadas: cidLiberadas,
        ruasTotal: cidRuas,
        assinantes: cidAssinantes,
        diaFora: cidDiaFora,
        entregas: cidEntregas,
        dias: diasCidade.get(c.id) ?? [],
        zonas: (zonasPorCidade.get(c.id) ?? []).map((z) => ({ id: z.id, nome: z.nome })),
        bairros: bairroNodes,
      };
    });

    brRuas += estRuas;
    brAssinantes += estAssinantes;
    brDiaFora += estDiaFora;
    somaEntregas(brasilEntregas, estEntregas);
    if (estAtivo) {
      brLiberadas += estLiberadas;
      brAtendidas += estAtendidas;
    }

    return {
      id: e.id,
      nome: e.nome,
      sigla: e.sigla,
      href: `/territorio/${uf}`,
      ativo: estAtivo,
      status: statusFrom(estAtivo, estLiberadas, estAtendidas),
      pct: pct(estLiberadas, estAtendidas),
      liberadas: estLiberadas,
      ruasTotal: estRuas,
      ruasAtendidas: estAtendidas,
      assinantes: estAssinantes,
      diaFora: estDiaFora,
      entregas: estEntregas,
      cidades: cidadeNodes,
    };
  });

  return {
    estados: estadoNodes,
    brasil: {
      nome: "Brasil",
      href: "/",
      status: statusFrom(true, brLiberadas, brAtendidas),
      pct: pct(brLiberadas, brAtendidas),
      liberadas: brLiberadas,
      ruasTotal: brRuas,
      ruasAtendidas: brAtendidas,
      assinantes: brAssinantes,
      diaFora: brDiaFora,
      entregas: brasilEntregas,
    },
    semana: { inicio, fim },
    proximos,
    feriados,
  };
}

function groupBy<T, K>(items: T[], key: (t: T) => K) {
  const m = new Map<K, T[]>();
  for (const it of items) {
    const k = key(it);
    const list = m.get(k);
    if (list) list.push(it);
    else m.set(k, [it]);
  }
  return m;
}

// ---------------------------------------------------------------------------
// Navegação por slug
// ---------------------------------------------------------------------------
export async function getEstado(uf: string) {
  const t = await getTerritorio();
  const estado = t.estados.find((e) => e.sigla.toLowerCase() === uf.toLowerCase());
  return estado ? { t, estado } : null;
}

export async function getCidade(uf: string, cidadeSlug: string) {
  const r = await getEstado(uf);
  const cidade = r?.estado.cidades.find((c) => c.slug === cidadeSlug);
  return r && cidade ? { ...r, cidade } : null;
}

export async function getBairro(uf: string, cidadeSlug: string, bairroSlug: string) {
  const r = await getCidade(uf, cidadeSlug);
  const base = r?.cidade.bairros.find((b) => b.slug === bairroSlug);
  if (!r || !base) return null;
  const bairro: BairroNode = { ...base, ruas: await getRuasDoBairro(base.id) };
  return { ...r, bairro };
}

const num = (x: number | string | null) => (x == null ? null : Number(x));

/** Ruas de um bairro com a regra efetiva, os dias na VTEX e os assinantes (RPC territorio_ruas). */
export const getRuasDoBairro = cache(async (bairroId: number): Promise<RuaNode[]> => {
  await requireUser();
  const supabase = await createClient();
  const rows = await fetchAll<RuaRow>("territorio_ruas", (a, b) => supabase.rpc("territorio_ruas", { p_bairro_id: bairroId }).range(a, b));
  return rows.map((r) => {
    const lat = num(r.latitude);
    const lng = num(r.longitude);
    return {
      id: r.rua_id,
      logradouro: r.logradouro,
      cep: r.cep,
      liberada: r.ativa_efetiva,
      dias: (r.dias ?? []).slice().sort((x, y) => x - y),
      propria: r.nivel_origem === "RUA",
      assinantes: r.assinantes,
      diaFora: r.dia_fora,
      vtexDias: r.vtex_dias ?? [],
      logradouros: r.logradouros ?? 1,
      ponto: lat != null && lng != null ? [lng, lat] : null,
    };
  });
});

// ---------------------------------------------------------------------------
// Políticas de envio (frete, prazo e corte por UF e dia)
// ---------------------------------------------------------------------------
export const getPoliticas = cache(async (): Promise<PoliticaArea[]> => {
  // Antes do cliente do Supabase (que usa Date.now()): espera a requisição, sem prerender.
  await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tabela_frete")
    .select("uf, dia_semana, valor, prazo_dias, janela_dia, janela_fim, sabado, entrega_feriado")
    .eq("ativa", true);
  if (error) throw new Error(`[territorio] tabela_frete: ${error.message}`);
  return (data ?? []).map((p) => ({
    uf: p.uf as string,
    dia: p.dia_semana as number,
    valor: p.valor == null ? null : Number(p.valor),
    prazo: p.prazo_dias == null ? null : Number(p.prazo_dias),
    janelaDia: p.janela_dia as number | null,
    janelaFim: p.janela_fim as string | null,
    sabado: p.sabado as boolean,
    entregaFeriado: p.entrega_feriado as boolean,
  }));
});

/** " · feriado em 25/12": os feriados da semana atual, para completar a nota de um KPI ("" sem feriado). */
export function notaFeriados(t: Territorio) {
  const dias = [...t.feriados.keys()].filter((d) => d >= t.semana.inicio && d <= t.semana.fim).sort();
  return dias.length ? ` · feriado em ${dias.map((d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`).join(" e ")}` : "";
}

/** Dia de pico (1–7) e o total desse dia; null se não há entregas. */
export function pico(e: Entregas) {
  let melhor = -1;
  e.porDia.forEach((n, i) => {
    if (n > 0 && (melhor < 0 || n > e.porDia[melhor])) melhor = i;
  });
  return melhor < 0 ? null : { dia: melhor + 1, total: e.porDia[melhor] };
}

/** Os N dias com mais entregas, em ordem decrescente. */
export function topDias(e: Entregas, n = 2) {
  return e.porDia
    .map((total, i) => ({ dia: i + 1, total }))
    .filter((d) => d.total > 0)
    .sort((a, b) => b.total - a.total)
    .slice(0, n);
}
