import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/env";
import { iotaConfig, postIota, type EndpointIota, type ResultadoIota } from "./client";
import { carregarPublicacao, vigenciaEfetiva } from "./dados";
import { montarPayloadFrete, type OpcoesEnvio } from "./payload-frete";

/*
 * Envio de uma publicação ao Iota.Hub: POST /freight com todas as alterações
 * (regras de frete na VTEX), registrado em publicacao_envio.
 *
 * O painel NÃO atualiza assinaturas (decisão de 08/12/2026): o impacto nos
 * assinantes é só informativo e vai no resumo do frete. O antigo
 * POST /subscription/update não é mais chamado.
 *
 * Status da publicação: REVISAO/ERRO → ENVIADO (Iota.Hub aceitou) ou ERRO.
 * SUCESSO só quando o resultado da VTEX voltar (callback — contrato a definir).
 */

export type EnvioResumo = {
  ok: boolean;
  publicacaoId: number;
  tentativa: number;
  frete: { ok: boolean; httpStatus: number | null; erro: string | null };
  erro: string | null;
};

export type ParametrosEnvio = {
  publicacaoId: number;
  usuario: { id: string; email: string };
  observacao: string;
  aplicarAPartirDe?: string;
};

function opcoesBase(p: ParametrosEnvio, tentativa: number): OpcoesEnvio {
  const cfg = iotaConfig();
  return {
    ambiente: publicEnv.appEnv === "hlg" ? "HLG" : "PRODUCAO",
    modo: process.env.IOTA_MODO === "SIMULACAO" ? "SIMULACAO" : "REAL",
    tentativa,
    publicadoPor: p.usuario,
    publicadoEm: new Date().toISOString(),
    aplicarAPartirDe: vigenciaEfetiva(p.aplicarAPartirDe),
    // O painel não mexe em assinaturas. A CONFIRMAR o valor com o Iota.Hub.
    politicaAssinaturasAtivas: process.env.IOTA_POLITICA_ASSINATURAS ?? "NAO_ALTERAR",
    callbackUrl: cfg.callbackUrl,
    observacao: p.observacao,
    politicaTeste: process.env.IOTA_POLITICA_TESTE || null,
  };
}

/** Monta os payloads sem enviar (pré-visualização / validação com o Iota.Hub). */
export async function previsualizarEnvio(p: ParametrosEnvio) {
  const supabase = await createClient();
  const dados = await carregarPublicacao(supabase, p.publicacaoId);
  const op = opcoesBase({ ...p, aplicarAPartirDe: p.aplicarAPartirDe ?? dados.publicacao.aplicar_a_partir_de ?? undefined }, 0);
  const frete = await montarPayloadFrete(supabase, dados, op);
  return { frete };
}

/**
 * Motivo para não reenviar uma versão que falhou, ou null se pode. Bloqueia quando
 * já existe versão mais nova enviada (ENVIADO, SUCESSO ou ERRO): reenviar a antiga
 * desfaria o que a mais nova publicou. Para voltar atrás, cria-se uma alteração nova.
 */
export async function bloqueioDeReenvio(supabase: SupabaseClient, publicacaoId: number): Promise<string | null> {
  const { data, error } = await supabase
    .from("publicacao")
    .select("id")
    .gt("id", publicacaoId)
    .in("status", ["ENVIADO", "SUCESSO", "ERRO"])
    .order("id")
    .limit(1)
    .maybeSingle();
  if (error) return error.message;
  return data
    ? `A v${data.id}, mais nova, já foi enviada. Uma versão antiga não pode ser publicada de novo: para refazer estas alterações, crie uma alteração nova.`
    : null;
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
    erro,
  });
  if (publicacao.status !== "REVISAO" && publicacao.status !== "ERRO") {
    return vazio(`A publicação ${publicacao.id} está ${publicacao.status} e não pode ser enviada.`);
  }
  // Versionamento (reunião com a IOTA, 23/12/2026): nunca se publica uma versão antiga.
  // Reenviar uma versão que falhou só vale enquanto nenhuma versão mais nova foi enviada.
  if (publicacao.status === "ERRO") {
    const bloqueio = await bloqueioDeReenvio(supabase, publicacao.id);
    if (bloqueio) return vazio(bloqueio);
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

  let op: OpcoesEnvio;
  try {
    // Sem data explícita (ex.: reprocessar), vale a vigência gravada na revisão.
    op = opcoesBase({ ...p, aplicarAPartirDe: p.aplicarAPartirDe ?? publicacao.aplicar_a_partir_de ?? undefined }, tentativa);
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

  const payloadFrete = await montarPayloadFrete(supabase, dados, op);
  const rFrete = await postIota("freight", payloadFrete);
  await registrar("freight", 0, payloadFrete, rFrete);

  const resumo: EnvioResumo = {
    ok: rFrete.ok,
    publicacaoId: publicacao.id,
    tentativa,
    frete: { ok: rFrete.ok, httpStatus: rFrete.httpStatus, erro: rFrete.erro },
    erro: rFrete.erro,
  };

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
