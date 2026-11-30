import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/dal";
import { pct, slugify, statusFrom, type AreaStatus } from "./status";

/*
 * Camada de dados do Território (DER Iota.Hub, Supabase).
 *
 * Lê tudo com a sessão do usuário (RLS: public.is_allowed_user()) e agrega em
 * TypeScript. Com os volumes do seed (348 ruas, 524 assinaturas) é o caminho
 * mais simples; quando chegarem os dados reais, as agregações devem virar
 * views/RPC no banco (as funções públicas daqui ficam iguais).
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
};

export type BairroNode = Agregado & {
  slug: string;
  zona: { id: number; nome: string } | null;
  dias: number[];
  /** de onde vêm os dias do bairro */
  diasOrigem: "BAIRRO" | "CIDADE" | null;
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
};

// ---------------------------------------------------------------------------
// Datas (America/Sao_Paulo)
// ---------------------------------------------------------------------------
function hojeSP() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

function addDias(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 1 = segunda … 7 = domingo */
function diaIso(iso: string) {
  const dow = new Date(`${iso}T12:00:00Z`).getUTCDay();
  return dow === 0 ? 7 : dow;
}

export function semanaAtual() {
  const hoje = hojeSP();
  const inicio = addDias(hoje, 1 - diaIso(hoje));
  return { hoje, inicio, fim: addDias(inicio, 6) };
}

// ---------------------------------------------------------------------------
// Leitura paginada (PostgREST devolve no máximo `max_rows` = 1000 por chamada)
// ---------------------------------------------------------------------------
const PAGE = 1000;

type PageResult<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

async function fetchAll<T>(label: string, page: (from: number, to: number) => PageResult<T>) {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(`[territorio] ${label}: ${error.message}`);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

export type EstadoRow = { id: number; nome: string; sigla: string; status: "ATIVO" | "INATIVO" };
export type CidadeRow = { id: number; estado_id: number; nome: string; codigo_ibge: string; status: "ATIVO" | "INATIVO" };
export type ZonaRow = { id: number; cidade_id: number; nome: string };
export type BairroRow = { id: number; cidade_id: number; zona_id: number | null; nome: string; status: "ATIVO" | "INATIVO" };
export type RuaRow = {
  rua_id: number;
  bairro_id: number;
  cidade_id: number;
  logradouro: string;
  cep: string;
  nivel_origem: "CIDADE" | "BAIRRO" | "RUA" | null;
  dias: number[] | null;
  ativa_efetiva: boolean;
};
export type RegraRow = {
  nivel: "CIDADE" | "BAIRRO" | "RUA";
  cidade_id: number | null;
  bairro_id: number | null;
  regra_entrega_dia: { dia_semana: number }[];
};
type EndRef = { rua_id: number } | { rua_id: number }[] | null;
export type AssinaturaRow = { endereco: EndRef };
export type PedidoRow = { data_entrega_prevista: string; assinatura: { endereco: EndRef } | { endereco: EndRef }[] | null };

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

const novaEntrega = (): Entregas => ({ total: 0, porDia: [0, 0, 0, 0, 0, 0, 0] });
function somaEntregas(alvo: Entregas, e: Entregas) {
  alvo.total += e.total;
  e.porDia.forEach((n, i) => (alvo.porDia[i] += n));
}

export type TerritorioRows = {
  estados: EstadoRow[];
  cidades: CidadeRow[];
  zonas: ZonaRow[];
  bairros: BairroRow[];
  ruas: RuaRow[];
  regras: RegraRow[];
  assinaturas: AssinaturaRow[];
  pedidos: PedidoRow[];
};

/**
 * Carrega e agrega o território inteiro. `cache` = uma leitura por request,
 * compartilhada entre header, página e busca.
 */
export const getTerritorio = cache(async (): Promise<Territorio> => {
  await requireUser();
  const supabase = await createClient();
  const semana = semanaAtual();
  const { hoje, inicio, fim } = semana;

  const [estados, cidades, zonas, bairros, ruas, regras, assinaturas, pedidos] = await Promise.all([
    fetchAll<EstadoRow>("estado", (a, b) =>
      supabase.from("estado").select("id, nome, sigla, status").order("nome").range(a, b),
    ),
    fetchAll<CidadeRow>("cidade", (a, b) =>
      supabase.from("cidade").select("id, estado_id, nome, codigo_ibge, status").order("nome").range(a, b),
    ),
    fetchAll<ZonaRow>("zona", (a, b) => supabase.from("zona").select("id, cidade_id, nome").order("nome").range(a, b)),
    fetchAll<BairroRow>("bairro", (a, b) =>
      supabase.from("bairro").select("id, cidade_id, zona_id, nome, status").order("nome").range(a, b),
    ),
    fetchAll<RuaRow>("vw_regra_efetiva_rua", (a, b) =>
      supabase
        .from("vw_regra_efetiva_rua")
        .select("rua_id, bairro_id, cidade_id, logradouro, cep, nivel_origem, dias, ativa_efetiva")
        .order("logradouro")
        .range(a, b),
    ),
    fetchAll<RegraRow>("regra_entrega", (a, b) =>
      supabase
        .from("regra_entrega")
        .select("nivel, cidade_id, bairro_id, regra_entrega_dia(dia_semana)")
        .in("nivel", ["CIDADE", "BAIRRO"])
        .lte("vigencia_inicio", hoje)
        .or(`vigencia_fim.is.null,vigencia_fim.gt.${hoje}`)
        .range(a, b),
    ),
    fetchAll<AssinaturaRow>("assinatura", (a, b) =>
      supabase.from("assinatura").select("endereco(rua_id)").eq("status", "ATIVA").range(a, b),
    ),
    fetchAll<PedidoRow>("pedido_ciclo", (a, b) =>
      supabase
        .from("pedido_ciclo")
        .select("data_entrega_prevista, assinatura(endereco(rua_id))")
        .gte("data_entrega_prevista", inicio)
        .lte("data_entrega_prevista", fim)
        .neq("status", "CANCELADO")
        .range(a, b),
    ),
  ]);


  return montarTerritorio({ estados, cidades, zonas, bairros, ruas, regras, assinaturas, pedidos }, semana);
});

/** Agregação pura (sem I/O): linhas do banco → árvore Brasil › Estado › Cidade › Bairro › Rua. */
export function montarTerritorio(rows: TerritorioRows, semana: { inicio: string; fim: string }): Territorio {
  const { estados, cidades, zonas, bairros, ruas, regras, assinaturas, pedidos } = rows;
  const { inicio, fim } = semana;

  // ---- contagens por rua
  const assinantesPorRua = new Map<number, number>();
  for (const a of assinaturas) {
    const ruaId = one(a.endereco)?.rua_id;
    if (ruaId != null) assinantesPorRua.set(ruaId, (assinantesPorRua.get(ruaId) ?? 0) + 1);
  }
  const entregasPorRua = new Map<number, Entregas>();
  for (const p of pedidos) {
    const ruaId = one(one(p.assinatura)?.endereco ?? null)?.rua_id;
    if (ruaId == null) continue;
    const e = entregasPorRua.get(ruaId) ?? novaEntrega();
    e.total += 1;
    e.porDia[diaIso(p.data_entrega_prevista) - 1] += 1;
    entregasPorRua.set(ruaId, e);
  }

  // ---- regras vigentes (dias) por cidade e bairro
  const diasCidade = new Map<number, number[]>();
  const diasBairro = new Map<number, number[]>();
  for (const r of regras) {
    const dias = r.regra_entrega_dia.map((d) => d.dia_semana).sort((x, y) => x - y);
    if (r.nivel === "CIDADE" && r.cidade_id != null) diasCidade.set(r.cidade_id, dias);
    if (r.nivel === "BAIRRO" && r.bairro_id != null) diasBairro.set(r.bairro_id, dias);
  }

  const ruasPorBairro = groupBy(ruas, (r) => r.bairro_id);
  const bairrosPorCidade = groupBy(bairros, (b) => b.cidade_id);
  const zonasPorCidade = groupBy(zonas, (z) => z.cidade_id);
  const cidadesPorEstado = groupBy(cidades, (c) => c.estado_id);
  const zonaById = new Map(zonas.map((z) => [z.id, z]));

  const brasilEntregas = novaEntrega();
  let brLiberadas = 0;
  let brRuas = 0;
  let brAtendidas = 0;
  let brAssinantes = 0;

  const estadoNodes: EstadoNode[] = estados.map((e) => {
    const uf = e.sigla.toLowerCase();
    const estAtivo = e.status === "ATIVO";
    const estEntregas = novaEntrega();
    let estLiberadas = 0;
    let estRuas = 0;
    let estAtendidas = 0;
    let estAssinantes = 0;

    const cidadeNodes: CidadeNode[] = (cidadesPorEstado.get(e.id) ?? []).map((c) => {
      const slug = slugify(c.nome);
      const cidHref = `/territorio/${uf}/${slug}`;
      const cidAtiva = c.status === "ATIVO";
      const cidEntregas = novaEntrega();
      let cidLiberadas = 0;
      let cidRuas = 0;
      let cidAssinantes = 0;

      const bairroNodes: BairroNode[] = (bairrosPorCidade.get(c.id) ?? []).map((b) => {
        const bSlug = slugify(b.nome);
        const bEntregas = novaEntrega();
        let bAssinantes = 0;
        const ruaNodes: RuaNode[] = (ruasPorBairro.get(b.id) ?? []).map((r) => {
          const ass = assinantesPorRua.get(r.rua_id) ?? 0;
          bAssinantes += ass;
          const ent = entregasPorRua.get(r.rua_id);
          if (ent) somaEntregas(bEntregas, ent);
          return {
            id: r.rua_id,
            logradouro: r.logradouro,
            cep: r.cep,
            liberada: r.ativa_efetiva,
            dias: (r.dias ?? []).slice().sort((x, y) => x - y),
            propria: r.nivel_origem === "RUA",
            assinantes: ass,
          };
        });
        const liberadas = ruaNodes.filter((r) => r.liberada).length;
        const ativo = b.status === "ATIVO";
        const proprio = diasBairro.get(b.id);
        const herdado = diasCidade.get(c.id);
        cidLiberadas += liberadas;
        cidRuas += ruaNodes.length;
        cidAssinantes += bAssinantes;
        somaEntregas(cidEntregas, bEntregas);
        const zona = b.zona_id != null ? zonaById.get(b.zona_id) : undefined;
        return {
          id: b.id,
          nome: b.nome,
          slug: bSlug,
          href: `${cidHref}/${bSlug}`,
          ativo,
          status: statusFrom(ativo && cidAtiva && estAtivo, liberadas, ruaNodes.length),
          pct: pct(liberadas, ruaNodes.length),
          liberadas,
          ruasTotal: ruaNodes.length,
          assinantes: bAssinantes,
          entregas: bEntregas,
          zona: zona ? { id: zona.id, nome: zona.nome } : null,
          dias: proprio ?? herdado ?? [],
          diasOrigem: proprio ? "BAIRRO" : herdado ? "CIDADE" : null,
          ruas: ruaNodes,
          ruasPropria: ruaNodes.filter((r) => r.propria).length,
        };
      });

      estRuas += cidRuas;
      estAssinantes += cidAssinantes;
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
        entregas: cidEntregas,
        dias: diasCidade.get(c.id) ?? [],
        zonas: (zonasPorCidade.get(c.id) ?? []).map((z) => ({ id: z.id, nome: z.nome })),
        bairros: bairroNodes,
      };
    });

    brRuas += estRuas;
    brAssinantes += estAssinantes;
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
      entregas: brasilEntregas,
    },
    semana: { inicio, fim },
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
  const bairro = r?.cidade.bairros.find((b) => b.slug === bairroSlug);
  return r && bairro ? { ...r, bairro } : null;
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
