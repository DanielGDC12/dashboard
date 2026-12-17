"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/dal";
import { audit } from "@/lib/auth/audit";
import { createClient } from "@/lib/supabase/server";
import { consultarCep, type ConsultaCep } from "@/lib/mapa/ceps";
import { salvarEdicao, simularEdicao, type Desejo, type ResultadoEdicao } from "@/lib/rascunho/data";

/** Busca do mapa: o CEP tem entrega na VTEX? Onde fica? */
export async function consultarCepAction(cep: string): Promise<ConsultaCep | null> {
  await requireUser();
  return consultarCep(String(cep ?? "").slice(0, 12));
}

// -----------------------------------------------------------------------------
// 04 · Edição de área
// -----------------------------------------------------------------------------
type Falha = { ok: false; erro: string };

const dias = z.array(z.number().int().min(1).max(7)).max(7);
const status = z.enum(["ATIVO", "INATIVO"]);
const desejoSchema = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.enum(["CIDADE", "BAIRRO"]), id: z.number().int().positive(), status, dias }),
  z.object({ tipo: z.literal("RUA"), id: z.number().int().positive(), status, segueBairro: z.boolean(), dias }),
]);
const edicaoSchema = z.object({
  bairroId: z.number().int().positive(),
  desejos: z
    .array(desejoSchema)
    .min(1, "Nenhuma alteração para salvar.")
    .max(2000)
    .refine(
      (ds) => ds.every((d) => (d.tipo === "RUA" && d.segueBairro) || d.status === "INATIVO" || d.dias.length > 0),
      "Escolha pelo menos um dia de entrega para as áreas liberadas.",
    ),
});

export type EdicaoInput = z.input<typeof edicaoSchema>;

/** Prévia: quantos assinantes a edição impacta (sem gravar). */
export async function simularEdicaoAction(input: EdicaoInput) {
  await requireUser();
  const parsed = edicaoSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, erro: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  try {
    const supabase = await createClient();
    return { ok: true as const, ...(await simularEdicao(supabase, parsed.data.desejos as Desejo[], parsed.data.bairroId)) };
  } catch (err) {
    console.error("[simular-edicao]", err);
    return { ok: false as const, erro: "Não foi possível calcular o impacto." };
  }
}

/** "Salvar no rascunho". */
export async function salvarEdicaoAction(input: EdicaoInput): Promise<({ ok: true } & ResultadoEdicao) | Falha> {
  const user = await requireUser();
  const parsed = edicaoSchema.safeParse(input);
  if (!parsed.success) return { ok: false, erro: parsed.error.issues[0]?.message ?? "Dados inválidos." };

  let r: ResultadoEdicao;
  try {
    const supabase = await createClient();
    r = await salvarEdicao(supabase, user.email, parsed.data.desejos as Desejo[]);
  } catch (err) {
    console.error("[salvar-edicao]", err);
    return { ok: false, erro: (err as Error).message || "Não foi possível salvar no rascunho." };
  }

  if (r.alterados)
    await audit("rascunho_editado", {
      email: user.email,
      userId: user.authId,
      metadata: { publicacaoId: r.publicacaoId, bairroId: parsed.data.bairroId, alterados: r.alterados, itens: r.itens, impacto: r.impacto },
    });
  revalidatePath("/", "layout");
  return { ok: true, ...r };
}
