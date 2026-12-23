import "server-only";
import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/auth/dal";
import type { UserRole } from "@/lib/auth/whitelist";
import {
  carregarGeografia,
  carregarPublicacao,
  diasEfetivosRuas,
  hojeSP,
  origemDaRegra,
  proximaData,
  selectTodos,
  vigenciaEfetiva,
  type AcaoDer,
  type Geografia,
  type ItemRow,
  type Nivel,
} from "@/lib/iota/dados";
import { bloqueioDeReenvio } from "@/lib/iota/publicar";
import { alvoDoItem, diasAtuais, ruasDoAlvo } from "@/lib/iota/payload-frete";
import { situacaoConferencia, type Divergencia, type SituacaoConferencia, type TotaisDivergencia } from "@/lib/territorio/comparacao";
import { slugify } from "@/lib/territorio/status";

/*
 * Camada de dados das Publicações (Figma 05 Revisão, 06 Histórico, 07 Versão).
 * Lê com a sessão do usuário (RLS da whitelist); nomes de autores vêm da
 * whitelist pelo service role, como na tela de Usuários.
 */

export type StatusPub = "REVISAO" | "ENVIADO" | "SUCESSO" | "ERRO";
export type StatusItem = "PENDENTE" | "SUCESSO" | "ERRO";
export type TipoImpacto = "PULA" | "DUPLICA" | "MUDA_DIA";

export type Pessoa = { email: string; nome: string; role: UserRole | null };

export type ItemView = {
  id: number;
  nivel: Nivel;
  acao: AcaoDer;
  nome: string;
  /** Zona › Bairro (sem a cidade) */
  caminho: string[];
  cidadeId: number | null;
  cidade: string;
  uf: string;
  cep: string | null;
  /** bairro/cidade: quantas ruas da área seguem a regra (recebem a mudança de dias) */
  ruasSeguem: number;
  /** CEPs cobertos pela área */
  ceps: string[];
  antes: { ativa: boolean; dias: number[] };
  depois: { ativa: boolean; dias: number[] };
  /** item de rua com dias próprios (regra própria) */
  propria: boolean;
  /** bairro que deixa os dias próprios e volta a seguir a cidade */
  segueCidade: boolean;
  statusItem: StatusItem;
  impacto: Record<TipoImpacto, number>;
};

type ItemRowStatus = ItemRow & { status_item?: StatusItem };

type ImpactoRow = {
  id: number;
  tipo: TipoImpacto;
  dia_anterior: number | null;
  dia_novo: number | null;
  assinatura: {
    id: number;
    vtex_subscription_id: string;
    frequencia: string;
    plano_id: string | null;
    dia_entrega: number | null;
    proximo_ciclo: string | null;
    ultimo_ciclo: string | null;
    cep: string | null;
    rua_id: number | null;
  } | null;
};

// -----------------------------------------------------------------------------
// Auxiliares
// -----------------------------------------------------------------------------
async function pessoas(emails: string[]): Promise<Map<string, Pessoa>> {
  const mapa = new Map<string, Pessoa>();
  const lista = [...new Set(emails.filter(Boolean))];
  if (!lista.length) return mapa;
  try {
    const { data, error } = await createAdminClient().from("allowed_users").select("email, full_name, role").in("email", lista);
    if (error) throw new Error(error.message);
    for (const u of data ?? []) mapa.set(u.email, { email: u.email, nome: u.full_name || u.email.split("@")[0], role: u.role });
  } catch (err) {
    console.error("[publicacoes] pessoas", err);
  }
  for (const e of lista) if (!mapa.has(e)) mapa.set(e, { email: e, nome: e.split("@")[0], role: null });
  return mapa;
}

function descreverItens(geo: Geografia, itens: ItemRowStatus[], diasRua: Map<number, { dias: number[] }>): ItemView[] {
  const diasNovosCidade = new Map(
    itens.filter((i) => i.entidade_tipo === "CIDADE" && i.acao === "DIAS").map((i) => [i.entidade_id, i.valor_novo?.dias ?? []]),
  );
  return itens.map((item) => {
    const ctx = alvoDoItem(geo, item);
    const dias = diasAtuais(geo, item, ctx, diasRua);
    const ruas = ruasDoAlvo(geo, item);
    const bairro = ctx.bairroId ? geo.bairros.get(ctx.bairroId) : undefined;
    const zona = bairro?.zona_id ? geo.zonas.get(bairro.zona_id)?.nome : undefined;
    const caminho = [zona, item.entidade_tipo !== "BAIRRO" ? bairro?.nome : undefined].filter((x): x is string => !!x);
    const ativaAntes = (item.valor_anterior?.status ?? ctx.status) === "ATIVO";
    const ativaDepois =
      item.acao === "ATIVAR" ? true : item.acao === "INATIVAR" ? false : (item.valor_novo?.status ?? ctx.status) === "ATIVO";
    const rua = item.entidade_tipo === "RUA" ? geo.ruas.get(item.entidade_id) : undefined;
    // Bairro que volta a seguir a cidade: os dias dela com esta publicação, não os de quando foi editado.
    const segueCidade = item.entidade_tipo === "BAIRRO" && item.valor_novo?.segue_regra_cidade === true;
    const diasDaCidade = segueCidade && ctx.cidadeId ? (diasNovosCidade.get(ctx.cidadeId) ?? geo.diasRegra.CIDADE.get(ctx.cidadeId)) : undefined;
    return {
      id: item.id,
      nivel: item.entidade_tipo,
      acao: item.acao,
      nome: ctx.alvo.nome,
      caminho,
      cidadeId: ctx.cidadeId,
      cidade: ctx.alvo.hierarquia.cidade,
      uf: ctx.alvo.hierarquia.uf,
      cep: rua?.cep ?? null,
      ruasSeguem:
        item.entidade_tipo === "RUA"
          ? 0
          : ruas.filter((r) => r.segue_regra_bairro && (item.entidade_tipo === "BAIRRO" || !geo.diasRegra.BAIRRO.has(r.bairro_id))).length,
      ceps: ruas.map((r) => r.cep),
      antes: { ativa: ativaAntes, dias: item.valor_anterior?.dias ?? dias },
      depois: { ativa: ativaDepois, dias: diasDaCidade ?? item.valor_novo?.dias ?? dias },
      propria: item.entidade_tipo === "RUA" && item.acao === "DIAS" && item.valor_novo?.segue_regra_bairro !== true,
      segueCidade,
      statusItem: item.status_item ?? "PENDENTE",
      impacto: { PULA: 0, DUPLICA: 0, MUDA_DIA: 0 },
    };
  });
}

async function carregarImpactos(supabase: SupabaseClient, analiseId: number) {
  return selectTodos<ImpactoRow>((de, ate) =>
    supabase
      .from("impacto_assinatura")
      .select(
        "id, tipo, dia_anterior, dia_novo, assinatura(id, vtex_subscription_id, frequencia, plano_id, dia_entrega, proximo_ciclo, ultimo_ciclo, cep, rua_id)",
      )
      .eq("analise_id", analiseId)
      .order("id")
      .range(de, ate),
  );
}

/** Liga cada impacto ao item que o causou e soma por item. */
function atribuirImpactos(geo: Geografia, itens: ItemRow[], views: ItemView[], impactos: ImpactoRow[]) {
  const porId = new Map(views.map((v) => [v.id, v]));
  for (const imp of impactos) {
    const rua = imp.assinatura?.rua_id ? geo.ruas.get(imp.assinatura.rua_id) : undefined;
    const cidadeId = rua ? geo.bairros.get(rua.bairro_id)?.cidade_id : undefined;
    const origem = origemDaRegra(itens, rua, cidadeId);
    const v = origem ? porId.get(origem.id) : undefined;
    if (v) v.impacto[imp.tipo] += 1;
  }
}

// -----------------------------------------------------------------------------
// 05 · Revisão e publicação
// -----------------------------------------------------------------------------
export type FiltroAssinatura = "todas" | "muda" | "pula" | "duplica";
const FILTRO_TIPO: Record<Exclude<FiltroAssinatura, "todas">, TipoImpacto> = { muda: "MUDA_DIA", pula: "PULA", duplica: "DUPLICA" };

export type AssinaturaView = {
  id: number;
  codigo: string;
  frequencia: string;
  plano: string | null;
  /** rua do nosso cadastro (pelo CEP); sem número nem complemento */
  rua: string;
  cep: string;
  tipo: TipoImpacto;
  diaAntes: number | null;
  diaNovo: number | null;
  /** próxima entrega no dia novo (a partir de hoje) */
  proxima: string | null;
  /** perdem entrega: último ciclo na VTEX */
  ultima: string | null;
};

export const ASSINATURAS_POR_PAGINA = 10;

export type Revisao = Extract<Awaited<ReturnType<typeof getRevisao>>, { vazio: false }>;

export async function getRevisao(opts: { filtro: FiltroAssinatura; pagina: number }) {
  await requireUser();
  const supabase = await createClient();

  const { data: rev, error } = await supabase
    .from("publicacao")
    .select("id, criado_em")
    .eq("status", "REVISAO")
    .order("criado_em", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!rev) {
    const { count } = await supabase.from("rascunho_alteracao").select("id", { count: "exact", head: true }).is("publicacao_id", null);
    return { vazio: true as const, rascunhosSoltos: count ?? 0 };
  }

  const { publicacao, itens, analise } = await carregarPublicacao(supabase, rev.id);
  const impactos = analise ? await carregarImpactos(supabase, analise.id) : [];
  const ruaIdsImpacto = [...new Set(impactos.map((i) => i.assinatura?.rua_id).filter((x): x is number => !!x))];
  const geo = await carregarGeografia(supabase, itens, ruaIdsImpacto);
  const diasRua = await diasEfetivosRuas(supabase, itens.filter((i) => i.entidade_tipo === "RUA").map((i) => i.entidade_id));
  const views = descreverItens(geo, itens, diasRua);
  atribuirImpactos(geo, itens, views, impactos);

  const cidadeIds = [...new Set(views.map((v) => v.cidadeId).filter((x): x is number => !!x))];
  const cidades = [...new Set(views.map((v) => v.cidade).filter(Boolean))];

  // Entregas por dia (assinaturas ativas das cidades afetadas) antes × depois
  const antes = Array(7).fill(0) as number[];
  if (cidadeIds.length) {
    const ativas = await selectTodos<{ dia_entrega: number | null }>((de, ate) =>
      supabase
        .from("assinatura")
        .select("dia_entrega, rua!inner(bairro!inner(cidade_id))")
        .eq("status", "ATIVA")
        .in("rua.bairro.cidade_id", cidadeIds)
        .order("id")
        .range(de, ate),
    );
    for (const a of ativas) if (a.dia_entrega) antes[a.dia_entrega - 1] += 1;
  }
  const depois = [...antes];
  const contagem: Record<TipoImpacto, number> = { PULA: 0, DUPLICA: 0, MUDA_DIA: 0 };
  for (const imp of impactos) {
    contagem[imp.tipo] += 1;
    if ((imp.tipo === "MUDA_DIA" || imp.tipo === "PULA") && imp.dia_anterior) depois[imp.dia_anterior - 1] -= 1;
    if ((imp.tipo === "MUDA_DIA" || imp.tipo === "DUPLICA") && imp.dia_novo) depois[imp.dia_novo - 1] += 1;
  }

  const hoje = hojeSP();
  // Vigência escolhida (ou hoje): a análise foi calculada com ela (Fase 3.6).
  const vigencia = vigenciaEfetiva(publicacao.aplicar_a_partir_de, hoje);
  const todas: AssinaturaView[] = impactos
    .filter((i) => i.assinatura)
    .map((i) => {
      const a = i.assinatura!;
      const rua = a.rua_id ? geo.ruas.get(a.rua_id) : undefined;
      return {
        id: a.id,
        codigo: a.vtex_subscription_id,
        frequencia: a.frequencia,
        plano: a.plano_id,
        rua: rua?.logradouro ?? "—",
        cep: a.cep ?? "",
        tipo: i.tipo,
        diaAntes: i.dia_anterior ?? a.dia_entrega,
        diaNovo: i.dia_novo,
        proxima: proximaData(vigencia, i.dia_novo),
        ultima: a.ultimo_ciclo,
      };
    });
  const filtro = opts.filtro;
  const filtradas = filtro === "todas" ? todas : todas.filter((a) => a.tipo === FILTRO_TIPO[filtro]);
  const totalPaginas = Math.max(1, Math.ceil(filtradas.length / ASSINATURAS_POR_PAGINA));
  const pagina = Math.min(Math.max(1, opts.pagina), totalPaginas);

  const diasNovos = [...new Set(impactos.map((i) => i.dia_novo).filter((d): d is number => !!d))];
  if (!diasNovos.length)
    for (const v of views) if (v.acao === "DIAS") for (const d of v.depois.dias) if (!v.antes.dias.includes(d)) diasNovos.push(d);

  // Última edição do rascunho; sem registro (correção recém-criada), vale a criação.
  const { data: ultima, error: eUltima } = await supabase
    .from("rascunho_alteracao")
    .select("usuario_email, criado_em")
    .eq("publicacao_id", publicacao.id)
    .order("criado_em", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (eUltima) console.error("[publicacoes] última edição", eUltima.message);
  const editor = (ultima?.usuario_email as string | undefined) ?? publicacao.autor_email;
  const edicao = {
    autor: (await pessoas([editor])).get(editor)!,
    em: (ultima?.criado_em ?? rev.criado_em) as string,
  };

  return {
    vazio: false as const,
    publicacao,
    edicao,
    itens: views,
    cidades,
    analise,
    impacto: { total: impactos.length, ...contagem, porDia: { antes, depois } },
    assinaturas: {
      linhas: filtradas.slice((pagina - 1) * ASSINATURAS_POR_PAGINA, pagina * ASSINATURAS_POR_PAGINA),
      total: filtradas.length,
      pagina,
      totalPaginas,
    },
    diasNovos: [...new Set(diasNovos)].sort(),
    hoje,
    vigencia,
  };
}

// -----------------------------------------------------------------------------
// 06 · Histórico
// -----------------------------------------------------------------------------
type EnvioRow = {
  id: number;
  publicacao_id: number;
  tentativa: number;
  endpoint: "freight" | "subscription/update" | "callback";
  lote_pagina: number;
  enviado_em: string;
  http_status: number | null;
  erro: string | null;
  duracao_ms: number | null;
  response_body: { message?: string; protocolo?: string } | null;
  publicado_por: string | null;
  observacao: string | null;
};

const ENVIO_COLS =
  "id, publicacao_id, tentativa, endpoint, lote_pagina, enviado_em, http_status, erro, duracao_ms, response_body, publicado_por:request_payload->publicacao->publicado_por->>email, observacao:request_payload->publicacao->>observacao";

export type RegiaoStatus = { cidade: string; status: "publicada" | "falhou" | "pendente"; itens: number; itensErro: number };

export type PublicacaoCard = {
  id: number;
  status: StatusPub;
  tipo: string;
  origemId: number | null;
  totalItens: number;
  cidades: string[];
  regioes: RegiaoStatus[];
  criadaEm: string;
  enviadaEm: string | null;
  publicadaEm: string | null;
  erro: string | null;
  itensErro: number;
  assinaturas: number | null;
  protocolos: string[];
  tentativas: number;
};

export type EventoTrilha = {
  quando: string;
  quem: string;
  papel: string;
  oque: string;
  situacao: { tipo: "status"; status: StatusPub } | { tipo: "registrado" };
};

/** Cidade de cada item (rua → bairro → cidade), sem carregar todas as ruas. */
async function cidadesDosItens(supabase: SupabaseClient, itens: { entidade_tipo: Nivel; entidade_id: number }[]) {
  const ids = (n: Nivel) => [...new Set(itens.filter((i) => i.entidade_tipo === n).map((i) => i.entidade_id))];
  const ruas = ids("RUA").length
    ? await selectTodos<{ id: number; bairro_id: number }>((de, ate) =>
        supabase.from("rua").select("id, bairro_id").in("id", ids("RUA")).order("id").range(de, ate),
      )
    : [];
  const bairroIds = [...new Set([...ids("BAIRRO"), ...ruas.map((r) => r.bairro_id)])];
  const bairros = bairroIds.length
    ? await selectTodos<{ id: number; cidade_id: number }>((de, ate) =>
        supabase.from("bairro").select("id, cidade_id").in("id", bairroIds).order("id").range(de, ate),
      )
    : [];
  const cidadeIds = [...new Set([...ids("CIDADE"), ...bairros.map((b) => b.cidade_id)])];
  const { data: cidades } = cidadeIds.length ? await supabase.from("cidade").select("id, nome").in("id", cidadeIds) : { data: [] };
  const nomeCidade = new Map<number, string>((cidades ?? []).map((c: { id: number; nome: string }) => [c.id, c.nome]));
  const ruaBairro = new Map(ruas.map((r) => [r.id, r.bairro_id]));
  const bairroCidade = new Map(bairros.map((b) => [b.id, b.cidade_id]));
  return (i: { entidade_tipo: Nivel; entidade_id: number }) => {
    const cid =
      i.entidade_tipo === "CIDADE"
        ? i.entidade_id
        : bairroCidade.get(i.entidade_tipo === "BAIRRO" ? i.entidade_id : (ruaBairro.get(i.entidade_id) ?? -1));
    return cid ? (nomeCidade.get(cid) ?? "") : "";
  };
}

function regioesDe(status: StatusPub, itens: { cidade: string; status_item: StatusItem }[]): RegiaoStatus[] {
  const por = new Map<string, { itens: number; erro: number; ok: number }>();
  for (const i of itens) {
    const r = por.get(i.cidade) ?? { itens: 0, erro: 0, ok: 0 };
    r.itens += 1;
    if (i.status_item === "ERRO") r.erro += 1;
    if (i.status_item === "SUCESSO") r.ok += 1;
    por.set(i.cidade, r);
  }
  return [...por.entries()].map(([cidade, r]) => ({
    cidade,
    itens: r.itens,
    itensErro: r.erro,
    status: r.erro > 0 ? "falhou" : status === "SUCESSO" || (r.ok === r.itens && r.itens > 0) ? "publicada" : "pendente",
  }));
}

export const listPublicacoes = cache(async () => {
  await requireUser();
  const supabase = await createClient();

  const [pubs, itens, analises, envios] = await Promise.all([
    selectTodos<{ id: number; autor_email: string; publicacao_origem_id: number | null; status: StatusPub; tipo: string; total_itens: number; criado_em: string; publicado_em: string | null }>(
      (de, ate) =>
        supabase
          .from("publicacao")
          .select("id, autor_email, publicacao_origem_id, status, tipo, total_itens, criado_em, publicado_em")
          .order("id", { ascending: false })
          .range(de, ate),
    ),
    selectTodos<{ publicacao_id: number; entidade_tipo: Nivel; entidade_id: number; status_item: StatusItem }>((de, ate) =>
      supabase.from("publicacao_item").select("publicacao_id, entidade_tipo, entidade_id, status_item").order("id").range(de, ate),
    ),
    selectTodos<{ id: number; publicacao_id: number; qtd_assinaturas: number; gerada_em: string }>((de, ate) =>
      supabase.from("analise_impacto").select("id, publicacao_id, qtd_assinaturas, gerada_em").order("gerada_em").range(de, ate),
    ),
    selectTodos<EnvioRow>((de, ate) => supabase.from("publicacao_envio").select(ENVIO_COLS).order("enviado_em").range(de, ate)),
  ]);

  const cidadeDe = await cidadesDosItens(supabase, itens);
  const ultimaAnalise = new Map<number, { id: number; qtd_assinaturas: number }>();
  for (const a of analises) ultimaAnalise.set(a.publicacao_id, a);

  const cards: PublicacaoCard[] = pubs.map((p) => {
    const its = itens.filter((i) => i.publicacao_id === p.id).map((i) => ({ ...i, cidade: cidadeDe(i) }));
    const ens = envios.filter((e) => e.publicacao_id === p.id);
    const analise = ultimaAnalise.get(p.id);
    const ultimoComErro = [...ens].reverse().find((e) => e.erro);
    return {
      id: p.id,
      status: p.status,
      tipo: p.tipo,
      origemId: p.publicacao_origem_id,
      totalItens: its.length || p.total_itens,
      cidades: [...new Set(its.map((i) => i.cidade).filter(Boolean))],
      regioes: regioesDe(p.status, its),
      criadaEm: p.criado_em,
      enviadaEm: ens[0]?.enviado_em ?? null,
      publicadaEm: p.status === "SUCESSO" ? p.publicado_em : null,
      erro: p.status === "ERRO" ? (ultimoComErro?.erro ?? null) : null,
      itensErro: its.filter((i) => i.status_item === "ERRO").length,
      assinaturas: analise ? analise.qtd_assinaturas : null,
      protocolos: [...new Set(ens.map((e) => e.response_body?.protocolo).filter((x): x is string => !!x))],
      tentativas: new Set(ens.map((e) => e.tentativa)).size,
    };
  });

  // Trilha: criação, envios e recusas do Iota.Hub
  const quem = await pessoas([...pubs.map((p) => p.autor_email), ...envios.map((e) => e.publicado_por ?? "")]);
  const eventos: EventoTrilha[] = [];
  for (const p of pubs) {
    const autor = quem.get(p.autor_email)!;
    const card = cards.find((c) => c.id === p.id)!;
    eventos.push({
      quando: p.criado_em,
      quem: autor.nome,
      papel: autor.role ?? "",
      oque: `${p.tipo === "CORRECAO" ? "Criou a correção" : "Criou o rascunho"} v${p.id} (${card.totalItens} ${card.totalItens === 1 ? "alteração" : "alterações"})`,
      situacao: { tipo: "registrado" },
    });
    const ens = envios.filter((e) => e.publicacao_id === p.id);
    const tentativas = [...new Set(ens.map((e) => e.tentativa))];
    tentativas.forEach((t, idx) => {
      const da = ens.filter((e) => e.tentativa === t);
      const primeiro = da[0];
      const pessoa = quem.get(primeiro.publicado_por ?? p.autor_email)!;
      const ultima = idx === tentativas.length - 1;
      const falhou = da.some((e) => e.erro);
      eventos.push({
        quando: primeiro.enviado_em,
        quem: pessoa.nome,
        papel: pessoa.role ?? "",
        oque: `${idx === 0 ? "Publicou" : "Reenviou"} v${p.id} (${card.totalItens} ${card.totalItens === 1 ? "alteração" : "alterações"})`,
        situacao: ultima ? { tipo: "status", status: p.status } : { tipo: "status", status: falhou ? "ERRO" : "ENVIADO" },
      });
      const erro = da.find((e) => e.erro);
      if (erro)
        eventos.push({
          quando: erro.enviado_em,
          quem: "Iota.Hub",
          papel: "Sistema",
          oque: `v${p.id} recusada · ${erro.erro}`,
          situacao: { tipo: "status", status: "ERRO" },
        });
    });
  }
  eventos.sort((a, b) => (a.quando < b.quando ? 1 : -1));

  return { cards, trilha: eventos.slice(0, 8) };
});

// -----------------------------------------------------------------------------
// 07 · Versão
// -----------------------------------------------------------------------------
export type FiltroVersao = "tudo" | "areas" | "dias" | "erro";

export async function getVersao(id: number) {
  await requireUser();
  const supabase = await createClient();

  const [{ data: pub, error }, itens, enviosRes, anteriorRes] = await Promise.all([
    supabase
      .from("publicacao")
      .select("id, autor_email, publicacao_origem_id, status, tipo, total_itens, criado_em, publicado_em, aplicar_a_partir_de")
      .eq("id", id)
      .maybeSingle(),
    selectTodos<ItemRowStatus>((de, ate) =>
      supabase
        .from("publicacao_item")
        .select("id, entidade_tipo, entidade_id, acao, valor_anterior, valor_novo, status_item")
        .eq("publicacao_id", id)
        .order("id")
        .range(de, ate),
    ),
    supabase.from("publicacao_envio").select(ENVIO_COLS).eq("publicacao_id", id).order("enviado_em").order("lote_pagina"),
    supabase.from("publicacao").select("id").lt("id", id).order("id", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (error) throw new Error(error.message);
  if (!pub) return null;
  if (enviosRes.error) throw new Error(enviosRes.error.message);

  const envios = (enviosRes.data ?? []) as EnvioRow[];
  const { data: analise } = await supabase
    .from("analise_impacto")
    .select("id, qtd_assinaturas, qtd_pulam_entrega, qtd_entrega_duplicada")
    .eq("publicacao_id", id)
    .order("gerada_em", { ascending: false })
    .limit(1)
    .maybeSingle();

  const geo = await carregarGeografia(supabase, itens);
  const diasRua = await diasEfetivosRuas(supabase, itens.filter((i) => i.entidade_tipo === "RUA").map((i) => i.entidade_id));
  const views = descreverItens(geo, itens, diasRua);

  const status = pub.status as StatusPub;
  const regioes = regioesDe(status, views.map((v) => ({ cidade: v.cidade, status_item: v.statusItem })));
  const primeiro = envios[0];
  const ultimo = envios.at(-1);
  const publicadoPor = primeiro?.publicado_por ?? pub.autor_email;
  const quem = await pessoas([pub.autor_email, publicadoPor]);

  // Linha do tempo
  type Passo = { titulo: string; detalhe: string; quando: string | null; estado: "ok" | "erro" | "pendente" };
  const passos: Passo[] = [];
  if (primeiro) {
    passos.push({ titulo: "Enviada", detalhe: "painel validou e enviou ao Iota.Hub", quando: primeiro.enviado_em, estado: "ok" });
    const frete = envios.filter((e) => e.endpoint === "freight").at(-1) ?? primeiro;
    if (frete.http_status && frete.http_status < 300) {
      passos.push({ titulo: "Processando", detalhe: "Iota.Hub recebeu", quando: frete.enviado_em, estado: "ok" });
    } else {
      passos.push({ titulo: "Recusada pelo Iota.Hub", detalhe: frete.erro ?? "sem resposta", quando: frete.enviado_em, estado: "erro" });
    }
    for (const r of regioes.filter((r) => r.status === "falhou"))
      passos.push({ titulo: `Falhou em ${r.cidade}`, detalhe: `${r.itensErro} ${r.itensErro === 1 ? "item com erro" : "itens com erro"}`, quando: ultimo?.enviado_em ?? null, estado: "erro" });
    if (status === "SUCESSO" || regioes.some((r) => r.status === "publicada")) {
      const ok = regioes.filter((r) => r.status === "publicada").map((r) => r.cidade);
      passos.push({ titulo: ok.length && ok.length < regioes.length ? `Publicada em ${ok.join(", ")}` : "Publicada na VTEX", detalhe: "valendo na loja", quando: pub.publicado_em, estado: "ok" });
    } else if (status === "ENVIADO") {
      passos.push({ titulo: "Publicação na VTEX", detalhe: "aguardando o retorno do Iota.Hub (~15 min)", quando: null, estado: "pendente" });
    }
  }

  // Log técnico
  const log = [
    { quando: pub.criado_em as string, nivel: "OK" as const, texto: `painel · v${pub.id} criada · ${views.length} ${views.length === 1 ? "alteração" : "alterações"}` },
    ...envios.map((e) => ({
      quando: e.enviado_em,
      nivel: e.erro ? ("ERR" as const) : e.http_status ? ("OK" as const) : ("--" as const),
      texto: [
        `iota.hub · ${e.endpoint === "freight" ? "frete" : e.endpoint === "callback" ? "resultado (callback)" : `assinaturas lote ${e.lote_pagina}`}`,
        `tentativa ${e.tentativa}`,
        e.http_status ? `HTTP ${e.http_status}` : "sem resposta",
        e.response_body?.protocolo,
        e.erro ?? e.response_body?.message,
        e.duracao_ms != null ? `${e.duracao_ms} ms` : null,
      ]
        .filter(Boolean)
        .join(" · "),
    })),
  ];

  return {
    publicacao: { ...pub, status },
    anteriorId: (pub.publicacao_origem_id as number | null) ?? (anteriorRes.data?.id as number | undefined) ?? null,
    autor: quem.get(pub.autor_email)!,
    publicadoPor: quem.get(publicadoPor)!,
    enviadaEm: primeiro?.enviado_em ?? null,
    aplicadaEm: aplicadaEm(status, pub.publicado_em as string | null, envios, views.some((i) => i.statusItem === "SUCESSO")),
    vigencia: pub.aplicar_a_partir_de as string | null,
    /** Versionamento: motivo para não reenviar esta versão (há uma mais nova enviada). */
    reenvioBloqueado: status === "ERRO" ? await bloqueioDeReenvio(supabase, pub.id as number) : null,
    motivo: [...envios].reverse().find((e) => e.observacao)?.observacao ?? null,
    itens: views,
    regioes,
    analise: analise as { id: number; qtd_assinaturas: number; qtd_pulam_entrega: number; qtd_entrega_duplicada: number } | null,
    passos,
    log,
    erro: status === "ERRO" ? ([...envios].reverse().find((e) => e.erro)?.erro ?? null) : null,
    protocolos: [...new Set(envios.map((e) => e.response_body?.protocolo).filter((x): x is string => !!x))],
  };
}
export type Versao = NonNullable<Awaited<ReturnType<typeof getVersao>>>;

/**
 * Quando o resultado chegou ao cadastro. Publicada: publicado_em. Com erro, pode ter
 * publicado em parte: vale o último retorno da IOTA, se algum item foi aplicado.
 */
function aplicadaEm(status: StatusPub, publicadoEm: string | null, envios: EnvioRow[], algumAplicado: boolean) {
  if (status === "SUCESSO") return publicadoEm;
  if (status !== "ERRO" || !algumAplicado) return null;
  return envios.filter((e) => e.endpoint === "callback").at(-1)?.enviado_em ?? null;
}

// -----------------------------------------------------------------------------
// 07 · Versão: conferência Painel × VTEX (Fase 4.2)
// -----------------------------------------------------------------------------
export type RuaDivergente = {
  id: number;
  logradouro: string;
  cep: string;
  cidade: string;
  bairro: string;
  href: string;
  liberada: boolean;
  dias: number[];
  vtexDias: number[];
  divergencia: Divergencia;
};

export type LeituraVtex = {
  /** PARADA: em andamento, mas sem sinal há mais de 10 minutos */
  status: "EM_ANDAMENTO" | "PARADA" | "CONCLUIDA" | "FALHA" | "GRANDE_DEMAIS";
  erro: string | null;
};

export type Conferencia = {
  situacao: SituacaoConferencia;
  /** ruas das áreas desta versão */
  total: number;
  totais: TotaisDivergencia;
  tabelasEm: string | null;
  /** leitura dos CEPs da versão na VTEX; null = nunca pedida */
  leitura: LeituraVtex | null;
  /** até 50 ruas; os totais contam todas */
  ruas: RuaDivergente[];
};

/** RPC publicacao_conferencia_vtex */
type ConferenciaJson = {
  total: number;
  sem_vtex: number;
  com_vtex: number;
  dias: number;
  tabelas_em: string | null;
  leitura?: { status: Exclude<LeituraVtex["status"], "PARADA">; atualizada_em: string; erro: string | null } | null;
  ruas: {
    rua_id: number;
    logradouro: string;
    cep: string;
    uf: string;
    cidade: string;
    bairro: string;
    liberada: boolean;
    dias: number[];
    vtex_dias: number[];
    divergencia: Divergencia;
  }[];
};

/** Mesmo limite de leitura_vtex_abrir, que deixa recomeçar depois dele. */
const leituraParada = (l: { status: string; atualizada_em: string }) =>
  l.status === "EM_ANDAMENTO" && Date.now() - Date.parse(l.atualizada_em) > 10 * 60_000;

/**
 * Compara os dias que valem hoje nas ruas da versão com a cópia das tabelas de
 * frete da VTEX. null = não deu para conferir (o resto da tela não depende disto).
 */
export async function getConferencia(v: Pick<Versao, "publicacao" | "aplicadaEm" | "vigencia">): Promise<Conferencia | null> {
  await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("publicacao_conferencia_vtex", { p_publicacao_id: v.publicacao.id });
  if (error) {
    console.error("[publicacoes] publicacao_conferencia_vtex", error.message);
    return null;
  }
  const c = data as ConferenciaJson;
  return {
    situacao: situacaoConferencia({ aplicadaEm: v.aplicadaEm, vigencia: v.vigencia, hoje: hojeSP(), tabelasEm: c.tabelas_em }),
    total: c.total,
    totais: { semVtex: c.sem_vtex, comVtex: c.com_vtex, dias: c.dias },
    tabelasEm: c.tabelas_em,
    leitura: c.leitura ? { status: leituraParada(c.leitura) ? "PARADA" : c.leitura.status, erro: c.leitura.erro } : null,
    ruas: c.ruas.map((r) => ({
      id: r.rua_id,
      logradouro: r.logradouro,
      cep: r.cep,
      cidade: r.cidade,
      bairro: r.bairro,
      href: `/territorio/${r.uf.toLowerCase()}/${slugify(r.cidade)}/${slugify(r.bairro)}#rua-${r.rua_id}`,
      liberada: r.liberada,
      dias: r.dias,
      vtexDias: r.vtex_dias,
      divergencia: r.divergencia,
    })),
  };
}
