"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { autorizar, requireUser } from "@/lib/auth/dal";
import { audit } from "@/lib/auth/audit";
import { createClient } from "@/lib/supabase/server";
import { consultarCep, type ConsultaCep } from "@/lib/mapa/ceps";
import { searchKey, slugify, formatCep } from "@/lib/territorio/status";
import { salvarEdicao, simularEdicao, type Desejo, type ResultadoEdicao } from "@/lib/rascunho/data";

/** Busca do mapa: o CEP tem entrega na VTEX? Onde fica? */
export async function consultarCepAction(cep: string): Promise<ConsultaCep | null> {
  await requireUser();
  return consultarCep(String(cep ?? "").slice(0, 12));
}

// -----------------------------------------------------------------------------
// Busca do Território (estado, cidade, bairro, rua ou CEP) no escopo da página
// -----------------------------------------------------------------------------
export type EscopoBusca = { uf?: string; cidadeId?: number; bairroId?: number };
export type ItemBusca = { label: string; contexto: string; href: string };

const escopoSchema = z.object({
  uf: z.string().regex(/^[a-zA-Z]{2}$/).optional(),
  cidadeId: z.number().int().positive().optional(),
  bairroId: z.number().int().positive().optional(),
});

export async function buscarTerritorioAction(termo: string, escopo: EscopoBusca = {}): Promise<ItemBusca[]> {
  await requireUser();
  const e = escopoSchema.safeParse(escopo);
  const t = searchKey(String(termo ?? "").trim()).slice(0, 80);
  if (!e.success || t.length < 2) return [];
  const { uf, cidadeId, bairroId } = e.data;
  const supabase = await createClient();

  const [cid, achados] = await Promise.all([
    supabase.from("cidade").select("id, nome, estado(sigla, nome)"),
    supabase.rpc("territorio_buscar", { p_termo: t, p_uf: uf ?? null, p_cidade_id: cidadeId ?? null, p_bairro_id: bairroId ?? null, p_limite: 8 }),
  ]);
  if (cid.error || achados.error) {
    console.error("[busca]", cid.error?.message ?? achados.error?.message);
    return [];
  }
  type Cid = { id: number; nome: string; estado: { sigla: string; nome: string } | null };
  const cidades = new Map(((cid.data ?? []) as unknown as Cid[]).map((c) => [c.id, c]));
  const hrefCidade = (c: Cid) => `/territorio/${(c.estado?.sigla ?? "").toLowerCase()}/${slugify(c.nome)}`;

  const out: ItemBusca[] = [];
  if (!cidadeId && !bairroId) {
    const estados = new Map<string, string>();
    for (const c of cidades.values()) if (c.estado) estados.set(c.estado.sigla, c.estado.nome);
    for (const [sigla, nome] of estados) {
      if (uf && sigla !== uf.toUpperCase()) continue;
      if (!uf && (searchKey(nome).includes(t) || sigla.toLowerCase() === t)) out.push({ label: nome, contexto: `Estado · ${sigla}`, href: `/territorio/${sigla.toLowerCase()}` });
    }
    for (const c of cidades.values()) {
      if (uf && c.estado?.sigla !== uf.toUpperCase()) continue;
      if (searchKey(c.nome).includes(t)) out.push({ label: c.nome, contexto: `Cidade · ${c.estado?.sigla ?? ""}`, href: hrefCidade(c) });
    }
  }
  type Achado = { tipo: "BAIRRO" | "RUA"; id: number; nome: string; cep: string | null; bairro_id: number; bairro_nome: string; cidade_id: number };
  for (const a of (achados.data ?? []) as Achado[]) {
    const c = cidades.get(a.cidade_id);
    if (!c) continue;
    const hrefBairro = `${hrefCidade(c)}/${slugify(a.bairro_nome)}`;
    if (a.tipo === "BAIRRO") out.push({ label: a.nome, contexto: `Bairro · ${c.nome} — ${c.estado?.sigla ?? ""}`, href: hrefBairro });
    else out.push({ label: a.nome, contexto: `${formatCep(a.cep ?? "")} · ${a.bairro_nome}, ${c.nome}`, href: `${hrefBairro}#rua-${a.id}` });
  }
  return out.slice(0, 12);
}

// -----------------------------------------------------------------------------
// 04 · Edição de área
// -----------------------------------------------------------------------------
type Falha = { ok: false; erro: string };

const dias = z.array(z.number().int().min(1).max(7)).max(7);
const status = z.enum(["ATIVO", "INATIVO"]);
const desejoSchema = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("CIDADE"), id: z.number().int().positive(), status, dias }),
  z.object({ tipo: z.literal("BAIRRO"), id: z.number().int().positive(), status, segueCidade: z.boolean(), dias }),
  z.object({ tipo: z.literal("RUA"), id: z.number().int().positive(), status, segueBairro: z.boolean(), dias }),
]);
const id = z.number().int().positive();
const edicaoSchema = z.object({
  /** área aberta na gaveta */
  area: z.union([z.strictObject({ bairroId: id }), z.strictObject({ cidadeId: id })]),
  desejos: z
    .array(desejoSchema)
    .min(1, "Nenhuma alteração para salvar.")
    .max(2000, "Altere no máximo 2.000 áreas por vez.")
    .refine(
      (ds) => ds.every((d) => (d.tipo === "RUA" && d.segueBairro) || (d.tipo === "BAIRRO" && d.segueCidade) || d.status === "INATIVO" || d.dias.length > 0),
      "Escolha pelo menos um dia de entrega para as áreas liberadas.",
    ),
});

export type EdicaoInput = z.input<typeof edicaoSchema>;

/** Prévia: quantos assinantes a edição impacta (sem gravar). */
export async function simularEdicaoAction(input: EdicaoInput) {
  const auth = await autorizar("editar");
  if (!auth.ok) return auth;
  const parsed = edicaoSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, erro: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  try {
    const supabase = await createClient();
    return { ok: true as const, ...(await simularEdicao(supabase, parsed.data.desejos as Desejo[], parsed.data.area)) };
  } catch (err) {
    console.error("[simular-edicao]", err);
    return { ok: false as const, erro: "Não foi possível calcular o impacto." };
  }
}

/** "Salvar no rascunho". */
export async function salvarEdicaoAction(input: EdicaoInput): Promise<({ ok: true } & ResultadoEdicao) | Falha> {
  const auth = await autorizar("editar");
  if (!auth.ok) return auth;
  const { user } = auth;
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
      metadata: { publicacaoId: r.publicacaoId, ...parsed.data.area, alterados: r.alterados, itens: r.itens, impacto: r.impacto },
    });
  revalidatePath("/", "layout");
  return { ok: true, ...r };
}
