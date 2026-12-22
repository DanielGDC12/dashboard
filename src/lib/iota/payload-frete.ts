import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  SCHEMA_VERSION,
  TIPO_EVENTO,
  freteRequestSchema,
  type AlteracaoFrete,
  type FreteRequest,
} from "./contrato";
import {
  ACAO_DER_PARA_IOTA,
  carregarGeografia,
  diasEfetivosRuas,
  diasIota,
  faixasDeCeps,
  type Geografia,
  type ItemRow,
  type RuaRow,
} from "./dados";
import { aplicacaoVtex, paraPoliticaDeTeste, type PoliticaEnvio } from "./aplicacao";

/** Como a mudança desce na hierarquia. A CONFIRMAR com o Iota.Hub. */
export const PROPAGACAO = {
  /** Dias do bairro/cidade valem para filhos que seguem a regra; regra própria fica. */
  respeitaRegraPropria: "RESPEITA_REGRA_PROPRIA",
  /** Desativar bloqueia todos os filhos por precedência (sem mudar o status deles). */
  bloqueiaFilhos: "BLOQUEIA_FILHOS",
  /** Ativar libera só filhos que estão ATIVO. */
  liberaFilhosAtivos: "LIBERA_FILHOS_ATIVOS",
  /** Item de rua: só o próprio CEP. */
  somenteAlvo: "SOMENTE_ALVO",
} as const;

export const MOTIVO_EXCECAO = {
  regraPropriaRua: "REGRA_PROPRIA_RUA",
  regraPropriaBairro: "REGRA_PROPRIA_BAIRRO",
  ruaInativa: "RUA_INATIVA",
} as const;

export type OpcoesEnvio = {
  ambiente: "PRODUCAO" | "HLG";
  modo: "REAL" | "SIMULACAO";
  tentativa: number;
  publicadoPor: { id: string; email: string };
  publicadoEm: string; // ISO
  aplicarAPartirDe: string; // YYYY-MM-DD
  politicaAssinaturasAtivas: string;
  callbackUrl: string | null;
  observacao: string;
  /** Testes em produção: todas as políticas viram esta (ex. "16d9986"). */
  politicaTeste?: string | null;
};

export function ruasDoAlvo(geo: Geografia, item: ItemRow): RuaRow[] {
  const todas = [...geo.ruas.values()];
  if (item.entidade_tipo === "RUA") return todas.filter((r) => r.id === item.entidade_id);
  if (item.entidade_tipo === "BAIRRO") return todas.filter((r) => r.bairro_id === item.entidade_id);
  const bairros = new Set([...geo.bairros.values()].filter((b) => b.cidade_id === item.entidade_id).map((b) => b.id));
  return todas.filter((r) => bairros.has(r.bairro_id));
}

export function alvoDoItem(geo: Geografia, item: ItemRow) {
  let nome = "";
  let bairroId: number | null = null;
  let cidadeId: number | null = null;
  let status = "INATIVO";
  if (item.entidade_tipo === "RUA") {
    const rua = geo.ruas.get(item.entidade_id);
    nome = rua?.logradouro ?? "";
    status = rua?.status ?? status;
    bairroId = rua?.bairro_id ?? null;
  } else if (item.entidade_tipo === "BAIRRO") {
    bairroId = item.entidade_id;
  } else {
    cidadeId = item.entidade_id;
  }
  const bairro = bairroId ? geo.bairros.get(bairroId) : undefined;
  if (item.entidade_tipo === "BAIRRO") {
    nome = bairro?.nome ?? "";
    status = bairro?.status ?? status;
  }
  cidadeId ??= bairro?.cidade_id ?? null;
  const cidade = cidadeId ? geo.cidades.get(cidadeId) : undefined;
  if (item.entidade_tipo === "CIDADE") {
    nome = cidade?.nome ?? "";
    status = cidade?.status ?? status;
  }
  const estado = cidade ? geo.estados.get(cidade.estado_id) : undefined;
  const zona = bairro?.zona_id ? geo.zonas.get(bairro.zona_id) : undefined;
  return {
    status,
    bairroId,
    cidadeId,
    alvo: {
      nivel: item.entidade_tipo,
      id: item.entidade_id,
      nome,
      hierarquia: {
        uf: estado?.sigla ?? "",
        cidade: cidade?.nome ?? "",
        cidade_ibge: cidade?.codigo_ibge ?? "",
        zona: zona?.nome ?? null,
      },
    },
  };
}

/** Dias vigentes do alvo antes da publicação. */
export function diasAtuais(geo: Geografia, item: ItemRow, ctx: ReturnType<typeof alvoDoItem>, diasRua: Map<number, { dias: number[] }>) {
  if (item.entidade_tipo === "RUA") return diasRua.get(item.entidade_id)?.dias ?? [];
  if (item.entidade_tipo === "BAIRRO")
    return geo.diasRegra.BAIRRO.get(item.entidade_id) ?? (ctx.cidadeId ? geo.diasRegra.CIDADE.get(ctx.cidadeId) : undefined) ?? [];
  return geo.diasRegra.CIDADE.get(item.entidade_id) ?? [];
}

function excecoes(geo: Geografia, item: ItemRow, ruas: RuaRow[]): AlteracaoFrete["cobertura"]["excecoes"] {
  if (item.entidade_tipo === "RUA") return [];
  const out: AlteracaoFrete["cobertura"]["excecoes"] = [];
  for (const r of ruas) {
    if (item.acao === "DIAS") {
      if (!r.segue_regra_bairro) out.push({ nivel: "RUA", id: r.id, cep: r.cep, motivo: MOTIVO_EXCECAO.regraPropriaRua });
      else if (item.entidade_tipo === "CIDADE" && geo.diasRegra.BAIRRO.has(r.bairro_id))
        out.push({ nivel: "RUA", id: r.id, cep: r.cep, motivo: MOTIVO_EXCECAO.regraPropriaBairro });
    } else if (item.acao === "ATIVAR" && r.status === "INATIVO") {
      out.push({ nivel: "RUA", id: r.id, cep: r.cep, motivo: MOTIVO_EXCECAO.ruaInativa });
    }
  }
  return out;
}

function propagacao(item: ItemRow) {
  if (item.entidade_tipo === "RUA") return PROPAGACAO.somenteAlvo;
  if (item.acao === "DIAS") return PROPAGACAO.respeitaRegraPropria;
  if (item.acao === "INATIVAR") return PROPAGACAO.bloqueiaFilhos;
  return PROPAGACAO.liberaFilhosAtivos;
}

/** Monta e valida o body do POST /freight. */
export async function montarPayloadFrete(
  supabase: SupabaseClient,
  dados: {
    publicacao: { id: number; tipo: string; publicacao_origem_id: number | null };
    itens: ItemRow[];
    analise: { id: number; qtd_assinaturas: number; qtd_pulam_entrega: number; qtd_entrega_duplicada: number } | null;
  },
  op: OpcoesEnvio,
): Promise<FreteRequest> {
  const { publicacao, itens, analise } = dados;
  if (!itens.length) throw new Error(`Publicação ${publicacao.id} não tem itens.`);

  const geo = await carregarGeografia(supabase, itens);
  const diasRua = await diasEfetivosRuas(
    supabase,
    itens.filter((i) => i.entidade_tipo === "RUA").map((i) => i.entidade_id),
  );

  const { data: politicasData, error: errPol } = await supabase
    .from("tabela_frete")
    .select("vtex_id, uf, dia_semana")
    .eq("ativa", true)
    .not("vtex_id", "is", null);
  if (errPol) throw new Error(errPol.message);
  const politicas = (politicasData ?? []) as PoliticaEnvio[];

  // Áreas com item próprio nesta publicação: o item delas decide, não o da área-mãe.
  const ruasComItem = new Set(itens.filter((i) => i.entidade_tipo === "RUA").map((i) => i.entidade_id));
  const bairrosComItem = new Set(itens.filter((i) => i.entidade_tipo === "BAIRRO").map((i) => i.entidade_id));

  let qtdMudaDia = 0;
  if (analise) {
    const { count, error } = await supabase
      .from("impacto_assinatura")
      .select("id", { count: "exact", head: true })
      .eq("analise_id", analise.id)
      .eq("tipo", "MUDA_DIA");
    if (error) throw new Error(error.message);
    qtdMudaDia = count ?? 0;
  }

  const alteracoes: AlteracaoFrete[] = itens.map((item, i) => {
    const ctx = alvoDoItem(geo, item);
    const dias = diasAtuais(geo, item, ctx, diasRua);
    const ruas = ruasDoAlvo(geo, item);
    const statusAntes = item.valor_anterior?.status ?? ctx.status;
    const statusDepois = item.valor_novo?.status ?? (item.acao === "INATIVAR" ? "INATIVO" : item.acao === "ATIVAR" ? "ATIVO" : statusAntes);
    const diasDepois = item.valor_novo?.dias ?? dias;
    const exc = excecoes(geo, item, ruas);

    // CEPs em que a IOTA mexe: sem exceções, sem ruas/bairros com item próprio e,
    // quando a área fica liberada, só as ruas liberadas (estado ATIVO em todos os níveis).
    const desativa = item.acao === "INATIVAR" || statusDepois === "INATIVO";
    const statusDe = (nivel: string, id: number, atual: string | undefined) =>
      item.entidade_tipo === nivel && item.entidade_id === id ? statusDepois : (atual ?? "ATIVO");
    const cepsExc = new Set(exc.map((e) => e.cep));
    const ruasAplicar = ruas.filter((r) => {
      if (item.entidade_tipo !== "RUA" && ruasComItem.has(r.id)) return false;
      if (item.entidade_tipo === "CIDADE" && bairrosComItem.has(r.bairro_id)) return false;
      if (desativa) return true;
      if (cepsExc.has(r.cep)) return false;
      const bairro = geo.bairros.get(r.bairro_id);
      const cidade = bairro ? geo.cidades.get(bairro.cidade_id) : undefined;
      return (
        statusDe("RUA", r.id, r.status) === "ATIVO" &&
        statusDe("BAIRRO", r.bairro_id, bairro?.status) === "ATIVO" &&
        (!cidade || statusDe("CIDADE", cidade.id, cidade.status) === "ATIVO")
      );
    });

    return {
      seq: i + 1,
      item_id: String(item.id),
      acao: ACAO_DER_PARA_IOTA[item.acao],
      alvo: ctx.alvo,
      antes: { status: statusAntes, dias_entrega: diasIota(item.valor_anterior?.dias ?? dias) },
      depois: { status: statusDepois, dias_entrega: diasIota(diasDepois) },
      propagacao: propagacao(item),
      cobertura: { faixas_cep: faixasDeCeps(ruas.map((r) => r.cep)), excecoes: exc },
      aplicacao_vtex: (() => {
        const ap = aplicacaoVtex({
          acao: desativa ? "DESATIVAR" : ACAO_DER_PARA_IOTA[item.acao],
          uf: ctx.alvo.hierarquia.uf,
          diasDepois,
          politicas,
          faixas: faixasDeCeps(ruasAplicar.map((r) => r.cep)),
        });
        return op.politicaTeste ? paraPoliticaDeTeste(ap, op.politicaTeste) : ap;
      })(),
    };
  });

  const porAcao = { DEFINIR_DIAS: 0, DESATIVAR: 0, ATIVAR: 0 };
  for (const a of alteracoes) porAcao[a.acao] += 1;

  const payload: FreteRequest = {
    schema_version: SCHEMA_VERSION,
    tipo_evento: TIPO_EVENTO.frete,
    publicacao: {
      id: String(publicacao.id),
      chave_idempotencia: `mtq-frete-${publicacao.id}-t${op.tentativa}`,
      tipo: publicacao.tipo,
      publicacao_origem_id: publicacao.publicacao_origem_id
        ? { id: String(publicacao.publicacao_origem_id), tipo: publicacao.tipo }
        : null,
      ambiente: op.ambiente,
      modo: op.modo,
      publicado_por: { usuario_id: op.publicadoPor.id, email: op.publicadoPor.email },
      publicado_em: op.publicadoEm,
      vigencia: { aplicar_a_partir_de: op.aplicarAPartirDe, politica_assinaturas_ativas: op.politicaAssinaturasAtivas },
      callback_url: op.callbackUrl,
      observacao: op.observacao,
    },
    resumo: {
      total_alteracoes: alteracoes.length,
      por_acao: porAcao,
      impacto: {
        analise_id: analise ? String(analise.id) : null,
        qtd_assinaturas_afetadas: analise?.qtd_assinaturas ?? 0,
        qtd_pulam_entrega: analise?.qtd_pulam_entrega ?? 0,
        qtd_entrega_duplicada: analise?.qtd_entrega_duplicada ?? 0,
        qtd_muda_dia: qtdMudaDia,
      },
    },
    alteracoes,
  };
  return freteRequestSchema.parse(payload);
}
