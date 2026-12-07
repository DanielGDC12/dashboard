import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  SCHEMA_VERSION,
  TIPO_EVENTO,
  assinaturasRequestSchema,
  type AssinaturaIota,
  type AssinaturasRequest,
} from "./contrato";
import {
  ACAO_DER_PARA_IOTA,
  carregarGeografia,
  diaIota,
  diasEfetivosRuas,
  diasIota,
  origemDaRegra,
  proximaData,
  selectTodos,
  type ItemRow,
} from "./dados";
import type { OpcoesEnvio } from "./payload-frete";

/** A CONFIRMAR com o Iota.Hub. */
export const OPERACAO_VTEX = {
  MUDA_DIA: "ATUALIZAR_DIA_COMPRA",
  PULA: "PULAR_CICLO",
  DUPLICA: "AJUSTAR_PROXIMA_COMPRA",
} as const;

/** purchaseDay da VTEX Subscriptions — A CONFIRMAR o formato que o Iota.Hub repassa. */
const PURCHASE_DAY = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export type OpcoesLote = OpcoesEnvio & {
  tamanhoLote: number;
  canalAviso: string | null;
  prazoMinimoAvisoDias: number;
};

type ImpactoRow = {
  id: number;
  tipo: "PULA" | "DUPLICA" | "MUDA_DIA";
  dia_anterior: number | null;
  dia_novo: number | null;
  status_aviso: "PENDENTE" | "AVISADO" | "ACEITO";
  assinatura: {
    id: number;
    vtex_subscription_id: string;
    dia_entrega: number | null;
    proximo_ciclo: string | null;
    cliente: { vtex_client_id: string; email: string | null } | null;
    endereco: { cep: string; numero: string | null; rua_id: number } | null;
  } | null;
};

/**
 * Monta os lotes do POST /subscription/update a partir da última análise de
 * impacto da publicação. Retorna [] se não houver assinaturas impactadas.
 */
export async function montarLotesAssinaturas(
  supabase: SupabaseClient,
  dados: { publicacao: { id: number }; itens: ItemRow[]; analise: { id: number } | null },
  op: OpcoesLote,
): Promise<AssinaturasRequest[]> {
  const { publicacao, itens, analise } = dados;
  if (!analise) return [];

  const impactos = await selectTodos<ImpactoRow>((de, ate) =>
    supabase
      .from("impacto_assinatura")
      .select(
        "id, tipo, dia_anterior, dia_novo, status_aviso, assinatura(id, vtex_subscription_id, dia_entrega, proximo_ciclo, cliente(vtex_client_id, email), endereco(cep, numero, rua_id))",
      )
      .eq("analise_id", analise.id)
      .order("id")
      .range(de, ate),
  );
  if (!impactos.length) return [];

  const ruaIds = [...new Set(impactos.map((i) => i.assinatura?.endereco?.rua_id).filter((x): x is number => !!x))];
  const [geo, diasRua] = await Promise.all([carregarGeografia(supabase, itens, ruaIds), diasEfetivosRuas(supabase, ruaIds)]);

  const assinaturas: AssinaturaIota[] = impactos.map((imp, i) => {
    const a = imp.assinatura;
    const rua = a?.endereco ? geo.ruas.get(a.endereco.rua_id) : undefined;
    const bairro = rua ? geo.bairros.get(rua.bairro_id) : undefined;
    const cidade = bairro ? geo.cidades.get(bairro.cidade_id) : undefined;
    const estado = cidade ? geo.estados.get(cidade.estado_id) : undefined;
    const origem = origemDaRegra(itens, rua, cidade?.id);

    const diasAntes = rua ? (diasRua.get(rua.id)?.dias ?? []) : [];
    const diasDepois =
      origem?.acao === "DIAS" ? (origem.valor_novo?.dias ?? diasAntes) : origem?.acao === "INATIVAR" ? [] : diasAntes;

    const diaAntes = imp.dia_anterior ?? a?.dia_entrega ?? null;
    const proximaDepois = proximaData(op.aplicarAPartirDe, imp.dia_novo);

    return {
      seq: i + 1,
      assinatura_id: String(a?.id ?? ""),
      vtex_subscription_id: a?.vtex_subscription_id ?? "",
      cliente: { id: a?.cliente?.vtex_client_id ?? "", email: a?.cliente?.email ?? null },
      endereco: {
        cep: a?.endereco?.cep ?? "",
        rua: rua?.logradouro ?? "",
        numero: a?.endereco?.numero ?? null,
        bairro: bairro?.nome ?? "",
        cidade: cidade?.nome ?? "",
        cidade_ibge: cidade?.codigo_ibge ?? "",
        uf: estado?.sigla ?? "",
      },
      origem_regra: {
        item_id: origem ? String(origem.id) : null,
        acao: origem ? ACAO_DER_PARA_IOTA[origem.acao] : null,
        nivel_resolvido: origem?.entidade_tipo ?? null,
        alvo_id: origem?.entidade_id ?? null,
      },
      tipo_mudanca: imp.tipo,
      antes: { dias_entrega: diasIota(diasAntes), dia_assinatura: diaIota(diaAntes), proxima_entrega: a?.proximo_ciclo ?? null },
      depois: { dias_entrega: diasIota(diasDepois), dia_assinatura: diaIota(imp.dia_novo), proxima_entrega: proximaDepois },
      aviso: {
        status: imp.status_aviso,
        canal: op.canalAviso,
        enviado_em: null, // o DER não guarda quando o aviso saiu
        prazo_minimo_dias: op.prazoMinimoAvisoDias,
      },
      aceite: { status: imp.status_aviso === "ACEITO" ? "ACEITO" : "PENDENTE", aceito_em: null },
      acao_vtex: {
        operacao: OPERACAO_VTEX[imp.tipo],
        campos: {
          purchaseDay: imp.dia_novo ? PURCHASE_DAY[imp.dia_novo - 1] : null,
          nextPurchaseDate: proximaDepois,
        },
      },
    };
  });

  const tamanho = Math.max(1, op.tamanhoLote);
  const totalPaginas = Math.ceil(assinaturas.length / tamanho);
  return Array.from({ length: totalPaginas }, (_, p) => {
    const pagina = p + 1;
    const fatia = assinaturas.slice(p * tamanho, pagina * tamanho);
    const loteId = `mtq-assin-${publicacao.id}-a${analise.id}-p${pagina}`;
    return assinaturasRequestSchema.parse({
      schema_version: SCHEMA_VERSION,
      tipo_evento: TIPO_EVENTO.assinaturas,
      lote: {
        lote_id: loteId,
        chave_idempotencia: `${loteId}-t${op.tentativa}`,
        publicacao_id: String(publicacao.id),
        analise_impacto_id: String(analise.id),
        ambiente: op.ambiente,
        modo: op.modo,
        pagina,
        total_paginas: totalPaginas,
        total_no_lote: fatia.length,
        total_na_publicacao: assinaturas.length,
        callback_url: op.callbackUrl,
      },
      assinaturas: fatia,
    });
  });
}
