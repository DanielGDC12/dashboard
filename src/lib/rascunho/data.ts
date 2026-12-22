import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hojeSP, selectTodos, vigenciaEfetiva } from "@/lib/iota/dados";
import {
  aplicarItens,
  calcularImpacto,
  diaIsoDe,
  estadoDaRua,
  mesmosDias,
  normalizarDias,
  resumoImpacto,
  type Acao,
  type AssinaturaBase,
  type Base,
  type Impacto,
  type ItemRascunho,
  type Nivel,
  type StatusArea,
  type ValorItem,
} from "./impacto";

/*
 * Rascunho de território (Figma 04 · Edição de área).
 *
 * Modelo (DER):
 *  - publicacao REVISAO   = o rascunho em edição (no máximo um).
 *  - publicacao_item      = alteração líquida por área: até 2 por área, uma de
 *                           status (ATIVAR/INATIVAR) e uma de DIAS. valor_anterior
 *                           é sempre o publicado; se a edição volta ao publicado,
 *                           o item é apagado.
 *  - rascunho_alteracao   = log de cada edição (quem, quando, de → para).
 *  - analise_impacto      = recalculada a cada edição/desfazer (a anterior é
 *                           apagada). Só informativa: o painel não altera assinaturas.
 *
 * Lê e grava com a sessão do usuário (RLS da whitelist). Sem transação. As
 * ruas da base vêm da RPC rascunho_ruas (só as necessárias), não da cidade inteira.
 */

export type ItemDb = {
  id: number;
  entidade_tipo: Nivel;
  entidade_id: number;
  acao: Acao;
  valor_anterior: ValorItem;
  valor_novo: ValorItem;
};

/** Estado desejado de uma área (absoluto, não delta). */
export type Desejo =
  | { tipo: "CIDADE" | "BAIRRO"; id: number; status: StatusArea; dias: number[] }
  | { tipo: "RUA"; id: number; status: StatusArea; segueBairro: boolean; dias: number[] };

type ItemNovo = Omit<ItemDb, "id">;

const vigentes = (hoje: string) => `vigencia_fim.is.null,vigencia_fim.gt.${hoje}`;

// -----------------------------------------------------------------------------
// Leitura
// -----------------------------------------------------------------------------

/** Ruas que a base precisa ler além das que têm assinatura ativa nas cidades. */
export type AlvoBase = { ruaIds?: number[]; bairroIds?: number[] };

/** Ids das ruas citadas em itens/desejos. */
export function ruasCitadas(lista: { entidade_tipo?: Nivel; tipo?: Nivel; entidade_id?: number; id?: number }[]) {
  return [...new Set(lista.filter((i) => (i.entidade_tipo ?? i.tipo) === "RUA").map((i) => (i.entidade_id ?? i.id) as number))];
}

/**
 * Cadastro publicado das cidades informadas (status, regras de dias vigentes).
 * Bairros e regras de cidade/bairro: todos das cidades. Ruas: só as que importam
 * (RPC rascunho_ruas): as de `alvo` e as que têm assinatura ativa nas cidades.
 * Com o território real, ler todas as ruas de São Paulo a cada edição não cabe.
 */
/** Dia de entrega → dia da janela (políticas de envio ativas; SP e RJ usam as mesmas janelas). */
export async function carregarJanelas(supabase: SupabaseClient): Promise<Map<number, number>> {
  const { data, error } = await supabase.from("tabela_frete").select("dia_semana, janela_dia").eq("ativa", true).not("janela_dia", "is", null).order("id");
  if (error) throw new Error(error.message);
  const out = new Map<number, number>();
  for (const p of data ?? []) if (!out.has(p.dia_semana as number)) out.set(p.dia_semana as number, p.janela_dia as number);
  return out;
}

export async function carregarBase(supabase: SupabaseClient, cidadeIds: number[], alvo: AlvoBase = {}): Promise<Base> {
  const base: Base = {
    estadoAtivo: new Map(),
    cidades: new Map(),
    bairros: new Map(),
    ruas: new Map(),
    dias: { CIDADE: new Map(), BAIRRO: new Map(), RUA: new Map() },
  };
  if (!cidadeIds.length) return base;
  const hoje = hojeSP();

  const [cidades, bairros, ruas, regrasCidade, regrasBairro, janelas] = await Promise.all([
    selectTodos<{ id: number; status: StatusArea; estado: { status: StatusArea } | null }>((de, ate) =>
      supabase.from("cidade").select("id, status, estado(status)").in("id", cidadeIds).order("id").range(de, ate),
    ),
    selectTodos<{ id: number; cidade_id: number; status: StatusArea }>((de, ate) =>
      supabase.from("bairro").select("id, cidade_id, status").in("cidade_id", cidadeIds).order("id").range(de, ate),
    ),
    selectTodos<{ id: number; bairro_id: number; status: StatusArea; segue_regra_bairro: boolean; dias: number[] | null }>((de, ate) =>
      supabase
        .rpc("rascunho_ruas", { p_rua_ids: alvo.ruaIds ?? [], p_bairro_ids: alvo.bairroIds ?? [], p_cidade_ids: cidadeIds })
        .range(de, ate),
    ),
    selectTodos<{ cidade_id: number; regra_entrega_dia: { dia_semana: number }[] }>((de, ate) =>
      supabase
        .from("regra_entrega")
        .select("cidade_id, regra_entrega_dia(dia_semana)")
        .eq("nivel", "CIDADE")
        .in("cidade_id", cidadeIds)
        .lte("vigencia_inicio", hoje)
        .or(vigentes(hoje))
        .order("id")
        .range(de, ate),
    ),
    selectTodos<{ bairro_id: number; regra_entrega_dia: { dia_semana: number }[] }>((de, ate) =>
      supabase
        .from("regra_entrega")
        .select("bairro_id, regra_entrega_dia(dia_semana), bairro!inner(cidade_id)")
        .eq("nivel", "BAIRRO")
        .in("bairro.cidade_id", cidadeIds)
        .lte("vigencia_inicio", hoje)
        .or(vigentes(hoje))
        .order("id")
        .range(de, ate),
    ),
    carregarJanelas(supabase),
  ]);
  base.janelas = janelas;

  const dias = (r: { regra_entrega_dia: { dia_semana: number }[] }) => normalizarDias(r.regra_entrega_dia.map((d) => d.dia_semana));
  for (const c of cidades) {
    base.cidades.set(c.id, { status: c.status });
    base.estadoAtivo.set(c.id, c.estado?.status === "ATIVO");
  }
  for (const b of bairros) base.bairros.set(b.id, { cidade_id: b.cidade_id, status: b.status });
  for (const r of ruas) {
    base.ruas.set(r.id, { id: r.id, bairro_id: r.bairro_id, status: r.status, segue_regra_bairro: r.segue_regra_bairro });
    if (r.dias) base.dias.RUA.set(r.id, normalizarDias(r.dias));
  }
  for (const r of regrasCidade) base.dias.CIDADE.set(r.cidade_id, dias(r));
  for (const r of regrasBairro) base.dias.BAIRRO.set(r.bairro_id, dias(r));
  return base;
}

/** Rascunho em edição (publicação REVISAO mais recente) e seus itens. */
export async function carregarRascunho(supabase: SupabaseClient) {
  const { data: pub, error } = await supabase
    .from("publicacao")
    .select("id, tipo, autor_email")
    .eq("status", "REVISAO")
    .order("criado_em", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!pub) return { publicacao: null, itens: [] as ItemDb[] };
  const { data: itens, error: e2 } = await supabase
    .from("publicacao_item")
    .select("id, entidade_tipo, entidade_id, acao, valor_anterior, valor_novo")
    .eq("publicacao_id", pub.id)
    .order("id");
  if (e2) throw new Error(e2.message);
  return { publicacao: pub as { id: number; tipo: string; autor_email: string }, itens: (itens ?? []) as ItemDb[] };
}

/** Cidade de cada item (rua → bairro → cidade). */
export async function cidadesDosItens(supabase: SupabaseClient, itens: Pick<ItemDb, "entidade_tipo" | "entidade_id">[]) {
  const ids = (n: Nivel) => [...new Set(itens.filter((i) => i.entidade_tipo === n).map((i) => i.entidade_id))];
  const out = new Set(ids("CIDADE"));
  const ruas = ids("RUA");
  const bairros = ids("BAIRRO");
  if (ruas.length) {
    const { data, error } = await supabase.from("rua").select("bairro(cidade_id)").in("id", ruas);
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as unknown as { bairro: { cidade_id: number } | null }[]) if (r.bairro) out.add(r.bairro.cidade_id);
  }
  if (bairros.length) {
    const { data, error } = await supabase.from("bairro").select("cidade_id").in("id", bairros);
    if (error) throw new Error(error.message);
    for (const b of data ?? []) out.add(b.cidade_id as number);
  }
  return [...out];
}

async function assinaturasAtivas(supabase: SupabaseClient, cidadeIds: number[]): Promise<AssinaturaBase[]> {
  if (!cidadeIds.length) return [];
  const rows = await selectTodos<{ id: number; dia_entrega: number | null; dia_compra: number | null; rua_id: number | null }>((de, ate) =>
    supabase
      .from("assinatura")
      .select("id, dia_entrega, dia_compra, rua_id, rua!inner(bairro!inner(cidade_id))")
      .eq("status", "ATIVA")
      .in("rua.bairro.cidade_id", cidadeIds)
      .order("id")
      .range(de, ate),
  );
  return rows.filter((r) => r.rua_id != null).map((r) => ({ id: r.id, rua_id: r.rua_id!, dia_entrega: r.dia_entrega, dia_compra: r.dia_compra }));
}

// -----------------------------------------------------------------------------
// Publicado × desejado → itens
// -----------------------------------------------------------------------------

/** Valor publicado de uma área: status, dias efetivos (com herança) e regra própria. */
export function publicado(base: Base, tipo: Nivel, id: number) {
  if (tipo === "CIDADE") {
    const c = base.cidades.get(id);
    const dias = base.dias.CIDADE.get(id) ?? [];
    return c ? { status: c.status, dias, proprios: base.dias.CIDADE.get(id) ?? null, segueBairro: false } : null;
  }
  if (tipo === "BAIRRO") {
    const b = base.bairros.get(id);
    if (!b) return null;
    const proprios = base.dias.BAIRRO.get(id) ?? null;
    return { status: b.status, dias: proprios ?? base.dias.CIDADE.get(b.cidade_id) ?? [], proprios, segueBairro: false };
  }
  const r = base.ruas.get(id);
  const e = estadoDaRua(base, id);
  if (!r || !e) return null;
  return { status: r.status, dias: e.dias, proprios: r.segue_regra_bairro ? null : (base.dias.RUA.get(id) ?? null), segueBairro: r.segue_regra_bairro };
}

/**
 * Itens líquidos (0 a 2) de uma área para chegar ao estado desejado a partir do
 * publicado. `diasDoBairroDepois` = dias que a rua passa a herdar ao voltar a
 * seguir o bairro (só informativo no payload).
 */
export function itensDaArea(base: Base, d: Desejo, diasDoBairroDepois: number[] = []): ItemNovo[] {
  const pub = publicado(base, d.tipo, d.id);
  if (!pub) throw new Error(`Área ${d.tipo} ${d.id} não encontrada.`);
  const out: ItemNovo[] = [];
  if (d.status !== pub.status)
    out.push({
      entidade_tipo: d.tipo,
      entidade_id: d.id,
      acao: d.status === "ATIVO" ? "ATIVAR" : "INATIVAR",
      valor_anterior: { status: pub.status },
      valor_novo: { status: d.status },
    });

  const dias = normalizarDias(d.dias);
  if (d.tipo === "RUA") {
    if (d.segueBairro) {
      if (!pub.segueBairro)
        out.push({
          entidade_tipo: "RUA",
          entidade_id: d.id,
          acao: "DIAS",
          valor_anterior: { dias: pub.dias, segue_regra_bairro: false },
          valor_novo: { dias: normalizarDias(diasDoBairroDepois), segue_regra_bairro: true },
        });
    } else if (pub.segueBairro || !mesmosDias(dias, pub.proprios)) {
      out.push({
        entidade_tipo: "RUA",
        entidade_id: d.id,
        acao: "DIAS",
        valor_anterior: { dias: pub.dias, segue_regra_bairro: pub.segueBairro },
        valor_novo: { dias, segue_regra_bairro: false },
      });
    }
  } else if (!mesmosDias(dias, pub.dias)) {
    out.push({ entidade_tipo: d.tipo, entidade_id: d.id, acao: "DIAS", valor_anterior: { dias: pub.dias }, valor_novo: { dias } });
  }
  return out;
}

const tipoDoItem = (acao: Acao) => (acao === "DIAS" ? "DIAS" : "STATUS");
const chave = (i: { entidade_tipo: Nivel; entidade_id: number; acao: Acao }) => `${i.entidade_tipo}:${i.entidade_id}:${tipoDoItem(i.acao)}`;

/** Itens do rascunho depois de aplicar os desejos (substitui os das áreas editadas). */
export function mesclar(base: Base, atuais: ItemRascunho[], desejos: Desejo[]) {
  const editadas = new Set(desejos.map((d) => `${d.tipo}:${d.id}`));
  const mantidos = atuais.filter((i) => !editadas.has(`${i.entidade_tipo}:${i.entidade_id}`));
  // dias do bairro depois (para ruas que voltam a seguir o bairro)
  const novosAreas = desejos.filter((d) => d.tipo !== "RUA").flatMap((d) => itensDaArea(base, d));
  const parcial = aplicarItens(base, [...mantidos, ...novosAreas]);
  const novosRuas = desejos
    .filter((d) => d.tipo === "RUA")
    .flatMap((d) => {
      const bairroId = base.ruas.get(d.id)?.bairro_id;
      const b = bairroId ? parcial.bairros.get(bairroId) : undefined;
      const diasBairro = (bairroId && parcial.dias.BAIRRO.get(bairroId)) || (b && parcial.dias.CIDADE.get(b.cidade_id)) || [];
      return itensDaArea(base, d, diasBairro);
    });
  return { mantidos, novos: [...novosAreas, ...novosRuas] };
}

// -----------------------------------------------------------------------------
// Análise de impacto
// -----------------------------------------------------------------------------

/**
 * Impacto de um conjunto de itens (sem gravar). `dataReferencia` = vigência
 * (YYYY-MM-DD); define a semana de referência de PULA / DUPLICA. Padrão: hoje.
 */
export async function simularImpacto(
  supabase: SupabaseClient,
  itens: ItemRascunho[],
  cidadeIds: number[],
  base?: Base,
  dataReferencia: string = hojeSP(),
) {
  const b = base ?? (await carregarBase(supabase, cidadeIds, { ruaIds: ruasCitadas(itens) }));
  const assinaturas = await assinaturasAtivas(supabase, cidadeIds);
  return calcularImpacto(b, itens, assinaturas, diaIsoDe(dataReferencia));
}

/**
 * Recalcula e grava a análise de impacto do rascunho. Sem `dataReferencia`, usa
 * a vigência gravada na publicação (ou hoje, se não houver ou já tiver passado).
 */
export async function recalcularAnalise(supabase: SupabaseClient, publicacaoId: number, dataReferencia?: string) {
  if (!dataReferencia) {
    const { data: pub, error: ePub } = await supabase.from("publicacao").select("aplicar_a_partir_de").eq("id", publicacaoId).maybeSingle();
    if (ePub) throw new Error(ePub.message);
    dataReferencia = vigenciaEfetiva(pub?.aplicar_a_partir_de as string | null);
  }
  const { data: itens, error } = await supabase
    .from("publicacao_item")
    .select("id, entidade_tipo, entidade_id, acao, valor_anterior, valor_novo")
    .eq("publicacao_id", publicacaoId);
  if (error) throw new Error(error.message);
  const lista = (itens ?? []) as ItemDb[];
  const cidadeIds = await cidadesDosItens(supabase, lista);
  const impactos = lista.length ? await simularImpacto(supabase, lista, cidadeIds, undefined, dataReferencia) : [];

  const { data: anteriores } = await supabase.from("analise_impacto").select("id").eq("publicacao_id", publicacaoId);
  const anterioresIds = (anteriores ?? []).map((a) => a.id as number);

  const resumo = resumoImpacto(impactos);
  const { data: analise, error: e2 } = await supabase
    .from("analise_impacto")
    .insert({
      publicacao_id: publicacaoId,
      qtd_assinaturas: resumo.total,
      qtd_pulam_entrega: resumo.PULA,
      qtd_entrega_duplicada: resumo.DUPLICA,
      data_referencia: dataReferencia,
    })
    .select("id")
    .single();
  if (e2 || !analise) throw new Error(e2?.message ?? "Não foi possível gravar a análise de impacto.");

  const linhas = impactos.map((i: Impacto) => ({
    analise_id: analise.id,
    assinatura_id: i.assinatura_id,
    tipo: i.tipo,
    dia_anterior: i.dia_anterior,
    dia_novo: i.dia_novo,
  }));
  for (let k = 0; k < linhas.length; k += 500) {
    const { error: e3 } = await supabase.from("impacto_assinatura").insert(linhas.slice(k, k + 500));
    if (e3) {
      await supabase.from("analise_impacto").delete().eq("id", analise.id);
      throw new Error(e3.message);
    }
  }
  if (anterioresIds.length) await supabase.from("analise_impacto").delete().in("id", anterioresIds);
  return { analiseId: analise.id as number, dataReferencia, ...resumo };
}

/**
 * Fase 3.6: grava a vigência escolhida na revisão e, se a análise atual foi
 * calculada com outra data, recalcula o impacto com a nova.
 */
export async function definirVigencia(supabase: SupabaseClient, publicacaoId: number, data: string) {
  const hoje = hojeSP();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new Error("Data de vigência inválida.");
  if (data < hoje) throw new Error("A vigência não pode ser no passado.");
  const { data: pub, error } = await supabase.from("publicacao").select("id, status").eq("id", publicacaoId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!pub) throw new Error("Versão não encontrada.");
  if (pub.status !== "REVISAO") throw new Error("Só a versão em revisão pode mudar de vigência.");

  const { error: eUpd } = await supabase.from("publicacao").update({ aplicar_a_partir_de: data }).eq("id", publicacaoId);
  if (eUpd) throw new Error(eUpd.message);

  const { data: atual } = await supabase
    .from("analise_impacto")
    .select("data_referencia, gerada_em")
    .eq("publicacao_id", publicacaoId)
    .order("gerada_em", { ascending: false })
    .limit(1)
    .maybeSingle();
  // Análise antiga (sem data_referencia) foi calculada com o dia em que foi gerada.
  const refAtual = (atual?.data_referencia as string | null) ?? (atual ? hojeSP(new Date(atual.gerada_em as string)) : null);
  // Só o dia da semana entra no cálculo, mas a data fica gravada para a auditoria.
  if (refAtual === data) return { recalculada: false as const };
  const r = await recalcularAnalise(supabase, publicacaoId, data);
  return { recalculada: true as const, ...r };
}

/** Prévia da edição: impacto na área editada e no rascunho inteiro, sem gravar. */
export async function simularEdicao(supabase: SupabaseClient, desejos: Desejo[], bairroId: number) {
  const { itens: atuais } = await carregarRascunho(supabase);
  const cidadeIds = await cidadesDosItens(supabase, [
    ...atuais,
    ...desejos.map((d) => ({ entidade_tipo: d.tipo, entidade_id: d.id })),
  ]);
  const base = await carregarBase(supabase, cidadeIds, { ruaIds: [...ruasCitadas(atuais), ...ruasCitadas(desejos)], bairroIds: [bairroId] });
  const { mantidos, novos } = mesclar(base, atuais, desejos);
  const impactos = await simularImpacto(supabase, [...mantidos, ...novos], cidadeIds, base);
  const naArea = impactos.filter((i) => base.ruas.get(i.rua_id)?.bairro_id === bairroId);
  return {
    itensArea: novos.length,
    itensTotal: mantidos.length + novos.length,
    impactoArea: resumoImpacto(naArea),
    impactoTotal: resumoImpacto(impactos),
  };
}

// -----------------------------------------------------------------------------
// Estado do editor (04 · Edição de área)
// -----------------------------------------------------------------------------
export type EstadoArea = { status: StatusArea; dias: number[] };
export type EstadoRuaEdicao = EstadoArea & { segueBairro: boolean };

/** Publicado e rascunho (publicado + itens pendentes) do bairro e das suas ruas. */
export async function estadoEdicaoBairro(supabase: SupabaseClient, cidadeId: number, bairroId: number) {
  const { publicacao, itens } = await carregarRascunho(supabase);
  const base = await carregarBase(supabase, [cidadeId], { ruaIds: ruasCitadas(itens), bairroIds: [bairroId] });
  const rascunho = aplicarItens(base, itens);
  const b = base.bairros.get(bairroId);
  if (!b) return null;

  const area = (bs: Base): EstadoArea => ({
    status: bs.bairros.get(bairroId)!.status,
    dias: bs.dias.BAIRRO.get(bairroId) ?? bs.dias.CIDADE.get(cidadeId) ?? [],
  });
  const rua = (bs: Base, id: number): EstadoRuaEdicao => {
    const r = bs.ruas.get(id)!;
    return { status: r.status, segueBairro: r.segue_regra_bairro, dias: r.segue_regra_bairro ? [] : (bs.dias.RUA.get(id) ?? []) };
  };
  const ruaIds = [...base.ruas.values()].filter((r) => r.bairro_id === bairroId).map((r) => r.id);
  const comItem = new Set(itens.map((i) => `${i.entidade_tipo}:${i.entidade_id}`));

  return {
    rascunhoId: publicacao?.id ?? null,
    cidadeAtiva: base.cidades.get(cidadeId)?.status === "ATIVO" && (base.estadoAtivo.get(cidadeId) ?? false),
    diasCidade: rascunho.dias.CIDADE.get(cidadeId) ?? [],
    bairro: { publicado: area(base), rascunho: area(rascunho), pendente: comItem.has(`BAIRRO:${bairroId}`) },
    ruas: new Map(
      ruaIds.map((id) => [id, { publicado: rua(base, id), rascunho: rua(rascunho, id), pendente: comItem.has(`RUA:${id}`) }]),
    ),
  };
}

// -----------------------------------------------------------------------------
// Gravação
// -----------------------------------------------------------------------------

export type ResultadoEdicao = {
  publicacaoId: number | null;
  /** itens no rascunho depois da edição */
  itens: number;
  /** itens desta edição (criados, alterados ou desfeitos) */
  alterados: number;
  impacto: { total: number; PULA: number; DUPLICA: number; MUDA_DIA: number };
};

/**
 * Grava a edição de uma ou mais áreas no rascunho. Cria o rascunho (NORMAL)
 * se não houver um em revisão; apaga o rascunho se ele ficar vazio.
 */
export async function salvarEdicao(supabase: SupabaseClient, email: string, desejos: Desejo[]): Promise<ResultadoEdicao> {
  const { publicacao, itens: atuais } = await carregarRascunho(supabase);
  const cidadeIds = await cidadesDosItens(
    supabase,
    desejos.map((d) => ({ entidade_tipo: d.tipo, entidade_id: d.id })),
  );
  const base = await carregarBase(supabase, cidadeIds, { ruaIds: [...ruasCitadas(atuais), ...ruasCitadas(desejos)] });
  const { novos } = mesclar(base, atuais, desejos);

  // diff por área/tipo de item
  const editadas = new Set(desejos.map((d) => `${d.tipo}:${d.id}`));
  const atuaisEditadas = new Map(atuais.filter((i) => editadas.has(`${i.entidade_tipo}:${i.entidade_id}`)).map((i) => [chave(i), i]));
  const novosPorChave = new Map(novos.map((i) => [chave(i), i]));

  const inserir: ItemNovo[] = [];
  const atualizar: (ItemNovo & { id: number })[] = [];
  const apagar: ItemDb[] = [];
  const log: { entidade_tipo: Nivel; entidade_id: number; acao: Acao; valor_anterior: ValorItem; valor_novo: ValorItem }[] = [];

  for (const [k, novo] of novosPorChave) {
    const atual = atuaisEditadas.get(k);
    if (!atual) {
      inserir.push(novo);
      log.push({ ...novo });
    } else if (atual.acao !== novo.acao || JSON.stringify(atual.valor_novo) !== JSON.stringify(novo.valor_novo)) {
      atualizar.push({ ...novo, id: atual.id });
      log.push({ ...novo, valor_anterior: atual.valor_novo });
    }
  }
  for (const [k, atual] of atuaisEditadas) {
    if (novosPorChave.has(k)) continue;
    apagar.push(atual);
    // volta ao publicado
    log.push({ entidade_tipo: atual.entidade_tipo, entidade_id: atual.entidade_id, acao: atual.acao, valor_anterior: atual.valor_novo, valor_novo: atual.valor_anterior });
  }

  const alterados = inserir.length + atualizar.length + apagar.length;
  if (!alterados) {
    const total = atuais.length;
    return { publicacaoId: publicacao?.id ?? null, itens: total, alterados: 0, impacto: await resumoAtual(supabase, publicacao?.id) };
  }

  let pubId = publicacao?.id ?? null;
  if (!pubId) {
    const { data: nova, error } = await supabase
      .from("publicacao")
      .insert({ autor_email: email, status: "REVISAO", tipo: "NORMAL", total_itens: 0 })
      .select("id")
      .single();
    if (error || !nova) throw new Error(error?.message ?? "Não foi possível criar o rascunho.");
    pubId = nova.id as number;
  }

  if (inserir.length) {
    const { error } = await supabase.from("publicacao_item").insert(inserir.map((i) => ({ ...i, publicacao_id: pubId, status_item: "PENDENTE" })));
    if (error) throw new Error(error.message);
  }
  for (const i of atualizar) {
    const { error } = await supabase
      .from("publicacao_item")
      .update({ acao: i.acao, valor_anterior: i.valor_anterior, valor_novo: i.valor_novo })
      .eq("id", i.id);
    if (error) throw new Error(error.message);
  }
  if (apagar.length) {
    const { error } = await supabase.from("publicacao_item").delete().in("id", apagar.map((i) => i.id));
    if (error) throw new Error(error.message);
  }
  const { error: eLog } = await supabase
    .from("rascunho_alteracao")
    .insert(log.map((l) => ({ ...l, usuario_email: email, publicacao_id: pubId })));
  if (eLog) console.error("[rascunho] log", eLog.message);

  return finalizar(supabase, pubId, alterados);
}

/** 05 · "Desfazer" um item: a área volta ao publicado naquele aspecto (status ou dias). */
export async function desfazerItem(supabase: SupabaseClient, email: string, itemId: number): Promise<ResultadoEdicao> {
  const { data: item, error } = await supabase
    .from("publicacao_item")
    .select("id, publicacao_id, entidade_tipo, entidade_id, acao, valor_anterior, valor_novo, publicacao!inner(status)")
    .eq("id", itemId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!item) throw new Error("Item não encontrado.");
  if ((item.publicacao as unknown as { status: string }).status !== "REVISAO") throw new Error("Só itens de um rascunho em revisão podem ser desfeitos.");

  const { error: eDel } = await supabase.from("publicacao_item").delete().eq("id", itemId);
  if (eDel) throw new Error(eDel.message);
  const { error: eLog } = await supabase.from("rascunho_alteracao").insert({
    usuario_email: email,
    publicacao_id: item.publicacao_id,
    entidade_tipo: item.entidade_tipo,
    entidade_id: item.entidade_id,
    acao: item.acao,
    valor_anterior: item.valor_novo,
    valor_novo: item.valor_anterior,
  });
  if (eLog) console.error("[rascunho] log", eLog.message);
  return finalizar(supabase, item.publicacao_id as number, 1);
}

/** Atualiza total_itens e a análise; apaga o rascunho se ficou vazio. */
async function finalizar(supabase: SupabaseClient, pubId: number, alterados: number): Promise<ResultadoEdicao> {
  const { count, error } = await supabase.from("publicacao_item").select("id", { count: "exact", head: true }).eq("publicacao_id", pubId);
  if (error) throw new Error(error.message);
  const total = count ?? 0;
  if (!total) {
    await supabase.from("rascunho_alteracao").delete().eq("publicacao_id", pubId);
    await supabase.from("analise_impacto").delete().eq("publicacao_id", pubId);
    const { error: eDel } = await supabase.from("publicacao").delete().eq("id", pubId).eq("status", "REVISAO");
    if (eDel) throw new Error(eDel.message);
    return { publicacaoId: null, itens: 0, alterados, impacto: { total: 0, PULA: 0, DUPLICA: 0, MUDA_DIA: 0 } };
  }
  await supabase.from("publicacao").update({ total_itens: total }).eq("id", pubId);
  const analise = await recalcularAnalise(supabase, pubId);
  return { publicacaoId: pubId, itens: total, alterados, impacto: { total: analise.total, PULA: analise.PULA, DUPLICA: analise.DUPLICA, MUDA_DIA: analise.MUDA_DIA } };
}

async function resumoAtual(supabase: SupabaseClient, pubId: number | undefined) {
  const vazio = { total: 0, PULA: 0, DUPLICA: 0, MUDA_DIA: 0 };
  if (!pubId) return vazio;
  const { data } = await supabase
    .from("analise_impacto")
    .select("qtd_assinaturas, qtd_pulam_entrega, qtd_entrega_duplicada")
    .eq("publicacao_id", pubId)
    .order("gerada_em", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return vazio;
  const PULA = data.qtd_pulam_entrega as number;
  const DUPLICA = data.qtd_entrega_duplicada as number;
  const total = data.qtd_assinaturas as number;
  return { total, PULA, DUPLICA, MUDA_DIA: Math.max(0, total - PULA - DUPLICA) };
}
