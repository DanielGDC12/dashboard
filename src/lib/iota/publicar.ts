import "server-only";
import { createClient } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/env";
import { iotaConfig, postIota, type EndpointIota, type ResultadoIota } from "./client";
import { carregarPublicacao, hojeSP } from "./dados";
import { montarPayloadFrete, type OpcoesEnvio } from "./payload-frete";
import { montarLotesAssinaturas, type OpcoesLote } from "./payload-assinaturas";

/*
 * Envio de uma publicação ao Iota.Hub:
 *   1. POST /freight com todas as alterações (regras de frete na VTEX)
 *   2. POST /subscription/update, um lote por vez (assinaturas impactadas)
 * Cada chamada fica registrada em publicacao_envio.
 *
 * Status da publicação: REVISAO/ERRO → ENVIADO (Iota.Hub aceitou) ou ERRO.
 * SUCESSO só quando o resultado da VTEX voltar (callback — contrato a definir).
 */

export type EnvioResumo = {
  ok: boolean;
  publicacaoId: number;
  tentativa: number;
  frete: { ok: boolean; httpStatus: number | null; erro: string | null };
  lotes: { pagina: number; ok: boolean; httpStatus: number | null; erro: string | null }[];
  erro: string | null;
};

export type ParametrosEnvio = {
  publicacaoId: number;
  usuario: { id: string; email: string };
  observacao: string;
  aplicarAPartirDe?: string;
};

function opcoesBase(p: ParametrosEnvio, tentativa: number): OpcoesLote {
  const cfg = iotaConfig();
  return {
    ambiente: publicEnv.appEnv === "hlg" ? "HLG" : "PRODUCAO",
    modo: process.env.IOTA_MODO === "SIMULACAO" ? "SIMULACAO" : "REAL",
    tentativa,
    publicadoPor: p.usuario,
    publicadoEm: new Date().toISOString(),
    aplicarAPartirDe: p.aplicarAPartirDe ?? hojeSP(),
    politicaAssinaturasAtivas: process.env.IOTA_POLITICA_ASSINATURAS ?? "AJUSTAR_PROXIMO_CICLO", // A CONFIRMAR
    callbackUrl: cfg.callbackUrl,
    observacao: p.observacao,
    tamanhoLote: Number(process.env.IOTA_TAMANHO_LOTE ?? 200),
    canalAviso: process.env.IOTA_CANAL_AVISO ?? "EMAIL", // A CONFIRMAR
    prazoMinimoAvisoDias: Number(process.env.IOTA_PRAZO_AVISO_DIAS ?? 7), // A CONFIRMAR
  } satisfies OpcoesEnvio & OpcoesLote;
}

/** Monta os payloads sem enviar (pré-visualização / validação com o Iota.Hub). */
export async function previsualizarEnvio(p: ParametrosEnvio) {
  const supabase = await createClient();
  const dados = await carregarPublicacao(supabase, p.publicacaoId);
  const op = opcoesBase(p, 0);
  const [frete, lotes] = await Promise.all([montarPayloadFrete(supabase, dados, op), montarLotesAssinaturas(supabase, dados, op)]);
  return { frete, lotes };
}

export async function enviarPublicacao(p: ParametrosEnvio): Promise<EnvioResumo> {
  const supabase = await createClient();
  const dados = await carregarPublicacao(supabase, p.publicacaoId);
  const { publicacao } = dados;

  const vazio = (erro: string): EnvioResumo => ({
    ok: false,
    publicacaoId: p.publicacaoId,
    tentativa: 0,
    frete: { ok: false, httpStatus: null, erro },
    lotes: [],
    erro,
  });
  if (publicacao.status !== "REVISAO" && publicacao.status !== "ERRO") {
    return vazio(`A publicação ${publicacao.id} está ${publicacao.status} e não pode ser enviada.`);
  }

  const { data: ultima, error: errUltima } = await supabase
    .from("publicacao_envio")
    .select("tentativa")
    .eq("publicacao_id", publicacao.id)
    .order("tentativa", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (errUltima) return vazio(errUltima.message);
  const tentativa = (ultima?.tentativa ?? 0) + 1;

  let op: OpcoesLote;
  try {
    op = opcoesBase(p, tentativa);
  } catch (err) {
    return vazio((err as Error).message);
  }

  const registrar = async (endpoint: EndpointIota, lotePagina: number, payload: unknown, r: ResultadoIota) => {
    const { error } = await supabase.from("publicacao_envio").insert({
      publicacao_id: publicacao.id,
      tentativa,
      endpoint,
      lote_pagina: lotePagina,
      request_payload: payload,
      http_status: r.httpStatus,
      response_body: r.body,
      erro: r.erro,
      duracao_ms: r.duracaoMs,
    });
    if (error) console.error("[iota] registrar envio", error.message);
  };

  // 1) Frete
  const payloadFrete = await montarPayloadFrete(supabase, dados, op);
  const rFrete = await postIota("freight", payloadFrete);
  await registrar("freight", 0, payloadFrete, rFrete);

  const resumo: EnvioResumo = {
    ok: rFrete.ok,
    publicacaoId: publicacao.id,
    tentativa,
    frete: { ok: rFrete.ok, httpStatus: rFrete.httpStatus, erro: rFrete.erro },
    lotes: [],
    erro: rFrete.erro,
  };

  // 2) Assinaturas — só depois que o frete foi aceito
  if (rFrete.ok) {
    const lotes = await montarLotesAssinaturas(supabase, dados, op);
    for (const lote of lotes) {
      const r = await postIota("subscription/update", lote);
      await registrar("subscription/update", lote.lote.pagina, lote, r);
      resumo.lotes.push({ pagina: lote.lote.pagina, ok: r.ok, httpStatus: r.httpStatus, erro: r.erro });
    }
    const falhas = resumo.lotes.filter((l) => !l.ok);
    if (falhas.length) {
      resumo.ok = false;
      resumo.erro = `${falhas.length} de ${lotes.length} lote(s) de assinaturas falharam (páginas ${falhas.map((f) => f.pagina).join(", ")}).`;
    }
  }

  const { error: errStatus } = await supabase
    .from("publicacao")
    .update({
      status: resumo.ok ? "ENVIADO" : "ERRO",
      payload: payloadFrete,
      publicado_em: resumo.ok ? op.publicadoEm : null,
    })
    .eq("id", publicacao.id);
  if (errStatus) console.error("[iota] atualizar publicação", errStatus.message);

  return resumo;
}
