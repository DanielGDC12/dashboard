"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { autorizar } from "@/lib/auth/dal";
import { audit } from "@/lib/auth/audit";
import { createClient } from "@/lib/supabase/server";
import { dispararLeitura } from "@/lib/frete/disparar-leitura";
import { enviarPublicacao, previsualizarEnvio, type EnvioResumo } from "@/lib/iota/publicar";
import { definirVigencia, desfazerItem } from "@/lib/rascunho/data";

type Falha = { ok: false; erro: string };

const envioSchema = z.object({
  publicacaoId: z.coerce.number().int().positive(),
  motivo: z.string().trim().min(3, "Informe o motivo da alteração."),
  aplicarAPartirDe: z.iso.date().optional(),
});

function revalidar(id?: number) {
  revalidatePath("/", "layout");
  revalidatePath("/publicacoes");
  if (id) revalidatePath(`/publicacoes/${id}`);
}

/** 05 · Revisão e publicação → "Publicar versão". */
export async function publicarAction(input: z.input<typeof envioSchema>): Promise<EnvioResumo | Falha> {
  const auth = await autorizar("publicar");
  if (!auth.ok) return auth;
  const { user } = auth;
  const parsed = envioSchema.safeParse(input);
  if (!parsed.success) return { ok: false, erro: parsed.error.issues[0]?.message ?? "Dados inválidos." };

  const { publicacaoId, motivo, aplicarAPartirDe } = parsed.data;
  let resumo: EnvioResumo;
  try {
    // O impacto que vai no payload tem de ser o da vigência escolhida (Fase 3.6).
    if (aplicarAPartirDe) await definirVigencia(await createClient(), publicacaoId, aplicarAPartirDe);
    resumo = await enviarPublicacao({ publicacaoId, usuario: { id: user.id, email: user.email }, observacao: motivo, aplicarAPartirDe });
  } catch (err) {
    console.error("[publicar]", err);
    return { ok: false, erro: (err as Error).message };
  }

  await audit(resumo.ok ? "publicacao_enviada" : "publicacao_falhou", {
    email: user.email,
    userId: user.authId,
    metadata: { publicacaoId, tentativa: resumo.tentativa, erro: resumo.erro, aplicarAPartirDe },
  });
  revalidar(publicacaoId);
  return resumo;
}

const vigenciaSchema = z.object({
  publicacaoId: z.coerce.number().int().positive(),
  data: z.iso.date(),
});

/**
 * 05 · "Quando passa a valer": grava a vigência e recalcula o impacto com a nova
 * semana de referência (PULA / DUPLICA dependem do dia em que a mudança vale).
 */
export async function definirVigenciaAction(
  input: z.input<typeof vigenciaSchema>,
): Promise<{ ok: true; recalculada: boolean } | Falha> {
  const auth = await autorizar("editar");
  if (!auth.ok) return auth;
  const { user } = auth;
  const parsed = vigenciaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, erro: parsed.error.issues[0]?.message ?? "Data inválida." };
  const { publicacaoId, data } = parsed.data;
  try {
    const r = await definirVigencia(await createClient(), publicacaoId, data);
    if (r.recalculada)
      await audit("publicacao_vigencia_alterada", {
        email: user.email,
        userId: user.authId,
        metadata: { publicacaoId, vigencia: data, impacto: { total: r.total, PULA: r.PULA, DUPLICA: r.DUPLICA, MUDA_DIA: r.MUDA_DIA } },
      });
    revalidar(publicacaoId);
    revalidatePath("/publicacoes/revisao");
    return { ok: true, recalculada: r.recalculada };
  } catch (err) {
    console.error("[vigencia]", err);
    return { ok: false, erro: (err as Error).message };
  }
}

/** 07 · Versão com falha → "Reprocessar": reenvia a mesma versão (nova tentativa). */
export async function reenviarAction(publicacaoId: number): Promise<EnvioResumo | Falha> {
  const auth = await autorizar("publicar");
  if (!auth.ok) return auth;
  const { user } = auth;
  const id = Number(publicacaoId);
  const supabase = await createClient();
  const { data: ultimo } = await supabase
    .from("publicacao_envio")
    .select("observacao:request_payload->publicacao->>observacao")
    .eq("publicacao_id", id)
    .order("enviado_em", { ascending: false })
    .limit(1)
    .maybeSingle();

  let resumo: EnvioResumo;
  try {
    resumo = await enviarPublicacao({
      publicacaoId: id,
      usuario: { id: user.id, email: user.email },
      observacao: (ultimo?.observacao as string | null) || `Reprocessamento da v${id}`,
    });
  } catch (err) {
    console.error("[reenviar]", err);
    return { ok: false, erro: (err as Error).message };
  }
  await audit(resumo.ok ? "publicacao_enviada" : "publicacao_falhou", {
    email: user.email,
    userId: user.authId,
    metadata: { publicacaoId: id, tentativa: resumo.tentativa, erro: resumo.erro, reprocesso: true },
  });
  revalidar(id);
  return resumo;
}

/**
 * 07 · "Corrigir e reenviar em nova versão": cria um rascunho CORRECAO com os
 * itens que falharam (ou, se nenhum foi marcado, os que não publicaram).
 */
export async function corrigirAction(publicacaoId: number): Promise<{ ok: true; id: number } | Falha> {
  const auth = await autorizar("editar");
  if (!auth.ok) return auth;
  const { user } = auth;
  const id = Number(publicacaoId);
  const supabase = await createClient();

  const [{ data: pub }, { data: revisao }, { data: itens, error: errItens }] = await Promise.all([
    supabase.from("publicacao").select("id, status").eq("id", id).maybeSingle(),
    supabase.from("publicacao").select("id").eq("status", "REVISAO").limit(1).maybeSingle(),
    supabase.from("publicacao_item").select("entidade_tipo, entidade_id, acao, valor_anterior, valor_novo, status_item").eq("publicacao_id", id),
  ]);
  if (!pub) return { ok: false, erro: "Versão não encontrada." };
  if (pub.status !== "ERRO") return { ok: false, erro: "Só versões que falharam podem ser corrigidas." };
  if (revisao) return { ok: false, erro: `Já existe um rascunho em revisão (v${revisao.id}). Publique ou descarte antes.` };
  if (errItens) return { ok: false, erro: errItens.message };

  const comErro = (itens ?? []).filter((i) => i.status_item === "ERRO");
  const naoPublicados = (itens ?? []).filter((i) => i.status_item !== "SUCESSO");
  const copiar = comErro.length ? comErro : naoPublicados.length ? naoPublicados : (itens ?? []);
  if (!copiar.length) return { ok: false, erro: "A versão não tem itens para corrigir." };

  const { data: nova, error } = await supabase
    .from("publicacao")
    .insert({ autor_email: user.email, publicacao_origem_id: id, status: "REVISAO", tipo: "CORRECAO", total_itens: copiar.length })
    .select("id")
    .single();
  if (error || !nova) return { ok: false, erro: error?.message ?? "Não foi possível criar a correção." };

  const { error: errCopia } = await supabase.from("publicacao_item").insert(
    copiar.map((i) => ({
      publicacao_id: nova.id,
      entidade_tipo: i.entidade_tipo,
      entidade_id: i.entidade_id,
      acao: i.acao,
      valor_anterior: i.valor_anterior,
      valor_novo: i.valor_novo,
      status_item: "PENDENTE",
    })),
  );
  if (errCopia) {
    await supabase.from("publicacao").delete().eq("id", nova.id);
    return { ok: false, erro: errCopia.message };
  }

  await audit("publicacao_correcao_criada", { email: user.email, userId: user.authId, metadata: { publicacaoId: nova.id, origem: id, itens: copiar.length } });
  revalidar(id);
  return { ok: true, id: nova.id };
}

/** 05 · "Descartar alterações": apaga o rascunho em revisão e seus rascunhos de edição. */
export async function descartarAction(publicacaoId: number): Promise<{ ok: true } | Falha> {
  const auth = await autorizar("editar");
  if (!auth.ok) return auth;
  const { user } = auth;
  const id = Number(publicacaoId);
  const supabase = await createClient();

  const { data: pub } = await supabase.from("publicacao").select("id, status, total_itens").eq("id", id).maybeSingle();
  if (!pub) return { ok: false, erro: "Rascunho não encontrado." };
  if (pub.status !== "REVISAO") return { ok: false, erro: "Só rascunhos em revisão podem ser descartados." };

  const { error: errRasc } = await supabase.from("rascunho_alteracao").delete().eq("publicacao_id", id);
  if (errRasc) return { ok: false, erro: errRasc.message };
  const { error } = await supabase.from("publicacao").delete().eq("id", id);
  if (error) return { ok: false, erro: error.message };

  await audit("publicacao_descartada", { email: user.email, userId: user.authId, metadata: { publicacaoId: id, itens: pub.total_itens } });
  revalidar(id);
  return { ok: true };
}

/** 07 · "Consultar a VTEX": lê os CEPs da versão nas políticas de envio (só leitura na VTEX). */
export async function consultarVtexAction(publicacaoId: number): Promise<{ ok: true } | Falha> {
  const auth = await autorizar("editar");
  if (!auth.ok) return auth;
  const id = Number(publicacaoId);
  if (!Number.isInteger(id) || id <= 0) return { ok: false, erro: "Versão inválida." };
  const h = await headers();
  const host = h.get("host");
  if (!host) return { ok: false, erro: "Não foi possível começar a consulta." };
  const protocolo = h.get("x-forwarded-proto")?.split(",")[0] ?? (host.startsWith("localhost") ? "http" : "https");
  const r = await dispararLeitura(id, `${protocolo}://${host}`);
  revalidatePath(`/publicacoes/${id}`);
  return r.ok ? { ok: true } : { ok: false, erro: r.motivo };
}

/** Payloads que seriam enviados, sem chamar o Iota.Hub. */
export async function previsualizarAction(publicacaoId: number) {
  const auth = await autorizar("publicar");
  if (!auth.ok) return auth;
  const { user } = auth;
  return previsualizarEnvio({
    publicacaoId: Number(publicacaoId),
    usuario: { id: user.id, email: user.email },
    observacao: "(pré-visualização)",
  });
}

/** 05 · "Desfazer" um item do rascunho: a área volta ao publicado naquele aspecto (status ou dias). */
export async function desfazerItemAction(itemId: number): Promise<{ ok: true; rascunhoVazio: boolean } | Falha> {
  const auth = await autorizar("editar");
  if (!auth.ok) return auth;
  const { user } = auth;
  const id = Number(itemId);
  if (!Number.isInteger(id) || id <= 0) return { ok: false, erro: "Item inválido." };
  try {
    const supabase = await createClient();
    const r = await desfazerItem(supabase, user.email, id);
    await audit("rascunho_item_desfeito", {
      email: user.email,
      userId: user.authId,
      metadata: { publicacaoId: r.publicacaoId, itemId: id, itensRestantes: r.itens, impacto: r.impacto },
    });
    revalidar(r.publicacaoId ?? undefined);
    return { ok: true, rascunhoVazio: !r.publicacaoId };
  } catch (err) {
    console.error("[desfazer]", err);
    return { ok: false, erro: (err as Error).message };
  }
}
