import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { StatusArea, ValorItem } from "@/lib/rascunho/impacto";
import { DIA_IOTA, type AcaoIota } from "./contrato";

/* Leituras e conversões compartilhadas pelos montadores de payload. */

export type Nivel = "CIDADE" | "BAIRRO" | "RUA";
export type AcaoDer = "ATIVAR" | "INATIVAR" | "DIAS";

export type PublicacaoRow = {
  id: number;
  autor_email: string;
  publicacao_origem_id: number | null;
  status: "REVISAO" | "ENVIADO" | "SUCESSO" | "ERRO";
  tipo: "NORMAL" | "REPROCESSO" | "CORRECAO";
  total_itens: number;
  /** Vigência escolhida na revisão (YYYY-MM-DD). Nula = hoje. */
  aplicar_a_partir_de: string | null;
};

export type ItemRow = {
  id: number;
  entidade_tipo: Nivel;
  entidade_id: number;
  acao: AcaoDer;
  valor_anterior: ValorItem;
  valor_novo: ValorItem;
};

export type RuaRow = {
  id: number;
  bairro_id: number;
  logradouro: string;
  cep: string;
  status: "ATIVO" | "INATIVO";
  segue_regra_bairro: boolean;
};

export type BairroRow = { id: number; cidade_id: number; zona_id: number | null; nome: string; status: StatusArea };
export type CidadeRow = { id: number; estado_id: number; nome: string; codigo_ibge: string; status: StatusArea };
export type EstadoRow = { id: number; sigla: string; status: StatusArea };
export type ZonaRow = { id: number; nome: string };

export const ACAO_DER_PARA_IOTA: Record<AcaoDer, AcaoIota> = {
  ATIVAR: "ATIVAR",
  INATIVAR: "DESATIVAR",
  DIAS: "DEFINIR_DIAS",
};

/** ISO 1..7 → "SEG".."DOM" */
export function diaIota(d: number | null | undefined): string | null {
  return d && d >= 1 && d <= 7 ? DIA_IOTA[d - 1] : null;
}
export function diasIota(dias: number[] | null | undefined): string[] {
  return [...new Set(dias ?? [])].sort((a, b) => a - b).map((d) => diaIota(d)).filter((d): d is string => !!d);
}

/** Agrupa CEPs-8 consecutivos em faixas { inicio, fim }. */
export function faixasDeCeps(ceps: string[]) {
  const nums = [...new Set(ceps.filter((c) => /^\d{8}$/.test(c)).map(Number))].sort((a, b) => a - b);
  const faixas: { inicio: string; fim: string }[] = [];
  const fmt = (n: number) => String(n).padStart(8, "0");
  for (const n of nums) {
    const ultima = faixas.at(-1);
    if (ultima && Number(ultima.fim) + 1 === n) ultima.fim = fmt(n);
    else faixas.push({ inicio: fmt(n), fim: fmt(n) });
  }
  return faixas;
}

/** Hoje em America/Sao_Paulo, YYYY-MM-DD. */
export function hojeSP(agora: Date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(agora);
}

/** Próxima data (>= a partir de) que cai no dia ISO informado. */
export function proximaData(aPartirDe: string, diaIso: number | null | undefined): string | null {
  if (!diaIso) return null;
  const d = new Date(`${aPartirDe}T12:00:00Z`);
  const atual = ((d.getUTCDay() + 6) % 7) + 1; // 1 = segunda
  d.setUTCDate(d.getUTCDate() + ((diaIso - atual + 7) % 7));
  return d.toISOString().slice(0, 10);
}

/** select paginado: o PostgREST corta em 1000 linhas por resposta. */
export async function selectTodos<T>(
  consulta: (de: number, ate: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>,
  pagina = 1000,
): Promise<T[]> {
  const out: T[] = [];
  for (let de = 0; ; de += pagina) {
    const { data, error } = await consulta(de, de + pagina - 1);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < pagina) return out;
  }
}

/** Roda a consulta em lotes de ids (filtros "in" grandes estouram o tamanho da URL). */
export async function emLotes<T>(ids: number[], consulta: (lote: number[]) => Promise<T[]>, tamanho = 200): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += tamanho) out.push(...(await consulta(ids.slice(i, i + tamanho))));
  return out;
}

/**
 * Carrega a geografia (rua → bairro → zona → cidade → estado) tocada pelos itens
 * de uma publicação e as regras de dias vigentes de bairros/cidades.
 */
export async function carregarGeografia(supabase: SupabaseClient, itens: ItemRow[], ruaIdsExtras: number[] = []) {
  const ids = (n: Nivel) => [...new Set(itens.filter((i) => i.entidade_tipo === n).map((i) => i.entidade_id))];
  const cidadeIdsItens = ids("CIDADE");
  const bairroIdsItens = ids("BAIRRO");
  const ruaIdsItens = [...new Set([...ids("RUA"), ...ruaIdsExtras])];

  // Ruas avulsas → seus bairros
  const ruasAvulsas = await emLotes(ruaIdsItens, (lote) =>
    selectTodos<RuaRow>((de, ate) =>
      supabase.from("rua").select("id, bairro_id, logradouro, cep, status, segue_regra_bairro").in("id", lote).order("id").range(de, ate),
    ),
  );

  // Bairros das cidades dos itens + bairros dos itens + bairros das ruas
  const bairrosDasCidades = cidadeIdsItens.length
    ? await selectTodos<BairroRow>((de, ate) =>
        supabase.from("bairro").select("id, cidade_id, zona_id, nome, status").in("cidade_id", cidadeIdsItens).order("id").range(de, ate),
      )
    : [];
  const jaLidos = new Set(bairrosDasCidades.map((b) => b.id));
  const outrosBairroIds = [...new Set([...bairroIdsItens, ...ruasAvulsas.map((r) => r.bairro_id)])].filter((id) => !jaLidos.has(id));
  const outrosBairros = await emLotes(outrosBairroIds, (lote) =>
    selectTodos<BairroRow>((de, ate) =>
      supabase.from("bairro").select("id, cidade_id, zona_id, nome, status").in("id", lote).order("id").range(de, ate),
    ),
  );
  const bairros = [...bairrosDasCidades, ...outrosBairros];
  const bairroIds = bairros.map((b) => b.id);

  // Todas as ruas dos bairros envolvidos (cobertura de CEP e exceções). Cidades
  // inteiras por cidade_id (São Paulo tem ~2,5 mil bairros: não cabem num filtro "in").
  const [ruasDasCidades, ruasDosOutros] = await Promise.all([
    cidadeIdsItens.length
      ? selectTodos<RuaRow & { bairro?: unknown }>((de, ate) =>
          supabase
            .from("rua")
            .select("id, bairro_id, logradouro, cep, status, segue_regra_bairro, bairro!inner(cidade_id)")
            .in("bairro.cidade_id", cidadeIdsItens)
            .order("id")
            .range(de, ate),
        )
      : Promise.resolve([]),
    emLotes(
      outrosBairroIds,
      (lote) =>
        selectTodos<RuaRow>((de, ate) =>
          supabase.from("rua").select("id, bairro_id, logradouro, cep, status, segue_regra_bairro").in("bairro_id", lote).order("id").range(de, ate),
        ),
    ),
  ]);
  const semBairro = (r: RuaRow & { bairro?: unknown }): RuaRow => ({ id: r.id, bairro_id: r.bairro_id, logradouro: r.logradouro, cep: r.cep, status: r.status, segue_regra_bairro: r.segue_regra_bairro });
  const ruasDosBairros = [...ruasDasCidades.map(semBairro), ...ruasDosOutros];

  const cidadeIds = [...new Set([...cidadeIdsItens, ...bairros.map((b) => b.cidade_id)])];
  const zonaIds = [...new Set(bairros.map((b) => b.zona_id).filter((z): z is number => !!z))];
  const [cidadesRes, zonasRes, regrasCidade, regrasBairro] = await Promise.all([
    cidadeIds.length ? supabase.from("cidade").select("id, estado_id, nome, codigo_ibge, status").in("id", cidadeIds) : null,
    zonaIds.length ? supabase.from("zona").select("id, nome").in("id", zonaIds) : null,
    cidadeIds.length
      ? supabase.from("regra_entrega").select("id, nivel, cidade_id, bairro_id, rua_id, regra_entrega_dia(dia_semana)").is("vigencia_fim", null).eq("nivel", "CIDADE").in("cidade_id", cidadeIds)
      : null,
    emLotes(bairroIds, async (lote) => {
      const r = await supabase
        .from("regra_entrega")
        .select("id, nivel, cidade_id, bairro_id, rua_id, regra_entrega_dia(dia_semana)")
        .is("vigencia_fim", null)
        .eq("nivel", "BAIRRO")
        .in("bairro_id", lote);
      if (r.error) throw new Error(r.error.message);
      return r.data ?? [];
    }),
  ]);
  for (const r of [cidadesRes, zonasRes, regrasCidade]) if (r?.error) throw new Error(r.error.message);
  const regrasRes = { data: [...(regrasCidade?.data ?? []), ...regrasBairro] };

  const cidades = (cidadesRes?.data ?? []) as CidadeRow[];
  const estadosRes = await supabase.from("estado").select("id, sigla, status").in("id", [...new Set(cidades.map((c) => c.estado_id))]);
  if (estadosRes.error) throw new Error(estadosRes.error.message);

  const ruas = new Map<number, RuaRow>([...ruasDosBairros, ...ruasAvulsas].map((r) => [r.id, r]));
  const diasRegra = { CIDADE: new Map<number, number[]>(), BAIRRO: new Map<number, number[]>() };
  for (const r of (regrasRes.data ?? []) as {
    nivel: Nivel;
    cidade_id: number | null;
    bairro_id: number | null;
    regra_entrega_dia: { dia_semana: number }[];
  }[]) {
    const dias = r.regra_entrega_dia.map((d) => d.dia_semana).sort((a, b) => a - b);
    if (r.nivel === "CIDADE" && r.cidade_id) diasRegra.CIDADE.set(r.cidade_id, dias);
    if (r.nivel === "BAIRRO" && r.bairro_id) diasRegra.BAIRRO.set(r.bairro_id, dias);
  }

  return {
    ruas,
    bairros: new Map(bairros.map((b) => [b.id, b])),
    cidades: new Map(cidades.map((c) => [c.id, c])),
    estados: new Map(((estadosRes.data ?? []) as EstadoRow[]).map((e) => [e.id, e])),
    zonas: new Map(((zonasRes?.data ?? []) as ZonaRow[]).map((z) => [z.id, z])),
    diasRegra,
  };
}
export type Geografia = Awaited<ReturnType<typeof carregarGeografia>>;

/** Dias da regra própria vigente das ruas informadas (só as que têm regra). */
export async function diasPropriosRuas(supabase: SupabaseClient, ruaIds: number[]) {
  const linhas = await emLotes(ruaIds, (lote) =>
    selectTodos<{ rua_id: number; regra_entrega_dia: { dia_semana: number }[] }>((de, ate) =>
      supabase
        .from("regra_entrega")
        .select("rua_id, regra_entrega_dia(dia_semana)")
        .is("vigencia_fim", null)
        .eq("nivel", "RUA")
        .in("rua_id", lote)
        .order("id")
        .range(de, ate),
    ),
  );
  return new Map(linhas.map((r) => [r.rua_id, r.regra_entrega_dia.map((d) => d.dia_semana).sort((a, b) => a - b)]));
}

/** Dias vigentes (antes da publicação) de uma rua, pela precedência Rua > Bairro > Cidade. */
export async function diasEfetivosRuas(supabase: SupabaseClient, ruaIds: number[]) {
  const mapa = new Map<number, { dias: number[]; nivel: Nivel | null; ativa: boolean }>();
  if (!ruaIds.length) return mapa;
  const rows = await selectTodos<{ rua_id: number; dias: number[] | null; nivel_origem: Nivel | null; ativa_efetiva: boolean }>(
    (de, ate) =>
      supabase.from("vw_regra_efetiva_rua").select("rua_id, dias, nivel_origem, ativa_efetiva").in("rua_id", ruaIds).order("rua_id").range(de, ate),
  );
  for (const r of rows) mapa.set(r.rua_id, { dias: r.dias ?? [], nivel: r.nivel_origem, ativa: r.ativa_efetiva });
  return mapa;
}

export async function carregarPublicacao(supabase: SupabaseClient, publicacaoId: number) {
  const [pub, itens, analise] = await Promise.all([
    supabase.from("publicacao").select("id, autor_email, publicacao_origem_id, status, tipo, total_itens, aplicar_a_partir_de").eq("id", publicacaoId).maybeSingle(),
    selectTodos<ItemRow>((de, ate) =>
      supabase
        .from("publicacao_item")
        .select("id, entidade_tipo, entidade_id, acao, valor_anterior, valor_novo")
        .eq("publicacao_id", publicacaoId)
        .order("id")
        .range(de, ate),
    ),
    supabase
      .from("analise_impacto")
      .select("id, qtd_assinaturas, qtd_pulam_entrega, qtd_entrega_duplicada, data_referencia")
      .eq("publicacao_id", publicacaoId)
      .order("gerada_em", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  for (const r of [pub, analise]) if (r.error) throw new Error(r.error.message);
  if (!pub.data) throw new Error(`Publicação ${publicacaoId} não encontrada.`);
  return {
    publicacao: pub.data as PublicacaoRow,
    itens,
    analise: analise.data as AnaliseRow | null,
  };
}

export type AnaliseRow = {
  id: number;
  qtd_assinaturas: number;
  qtd_pulam_entrega: number;
  qtd_entrega_duplicada: number;
  /** Vigência usada no cálculo (YYYY-MM-DD). Nula nas análises antigas = dia em que foi gerada. */
  data_referencia: string | null;
};

/** Vigência efetiva: a escolhida, se ainda não passou; senão hoje. */
export function vigenciaEfetiva(escolhida: string | null | undefined, hoje = hojeSP()) {
  return escolhida && escolhida >= hoje ? escolhida : hoje;
}

/**
 * Item da publicação que decide a regra da rua. Área fechada (em qualquer nível)
 * vence os dias; depois Rua > Bairro > Cidade.
 */
export function origemDaRegra(itens: ItemRow[], rua: RuaRow | undefined, cidadeId: number | undefined) {
  if (!rua) return null;
  const cobre = (i: ItemRow) =>
    i.entidade_id === (i.entidade_tipo === "RUA" ? rua.id : i.entidade_tipo === "BAIRRO" ? rua.bairro_id : cidadeId);
  return (
    itens.find((i) => i.acao === "INATIVAR" && cobre(i)) ??
    itens.find((i) => i.entidade_tipo === "RUA" && i.entidade_id === rua.id) ??
    itens.find(
      (i) => i.entidade_tipo === "BAIRRO" && i.entidade_id === rua.bairro_id && (i.acao !== "DIAS" || rua.segue_regra_bairro),
    ) ??
    itens.find((i) => i.entidade_tipo === "CIDADE" && i.entidade_id === cidadeId) ??
    null
  );
}
