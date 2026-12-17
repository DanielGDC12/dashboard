"use server";

import { headers } from "next/headers";
import { refresh } from "next/cache";
import { z } from "zod";
import type { PostgrestError } from "@supabase/supabase-js";
import { audit } from "@/lib/auth/audit";
import { getSessionState } from "@/lib/auth/dal";
import { normalizeEmail, type AllowedUser } from "@/lib/auth/whitelist";
import { createAdminClient } from "@/lib/supabase/admin";

/*
 * Ações da tela de usuários. TODAS exigem administrador, checado aqui no
 * servidor (Server Actions podem ser chamadas por POST direto, sem a tela).
 */

export type ActionState = { ok: true; message?: string } | { ok: false; error: string } | null;

const MSG = {
  notAdmin: "Só administradores podem gerenciar usuários.",
  session: "Sua sessão expirou. Entre de novo.",
  invalid: "Confira os campos e tente de novo.",
  notFound: "Usuário não encontrado. Atualize a página.",
  already: "Este e-mail já tem acesso ao painel.",
  self: "Você não pode fazer isso com o seu próprio usuário. Peça a outro administrador.",
  lastAdmin: "O painel precisa de pelo menos um administrador ativo.",
  generic: "Não foi possível concluir agora. Tente de novo em instantes.",
} as const;

type Admin = AllowedUser & { authId: string };

async function requireAdmin(): Promise<{ admin: Admin } | { ok: false; error: string }> {
  const state = await getSessionState();
  if (state.status !== "authenticated") return { ok: false, error: MSG.session };
  if (!state.user.isAdmin) return { ok: false, error: MSG.notAdmin };
  return { admin: state.user };
}

function dbError(where: string, error: PostgrestError): { ok: false; error: string } {
  if (error.hint === "last_admin") return { ok: false, error: MSG.lastAdmin };
  if (error.code === "23505") return { ok: false, error: MSG.already };
  console.error(`[usuarios] ${where}`, { code: error.code, message: error.message });
  return { ok: false, error: MSG.generic };
}

const roleSchema = z.enum(["gestao", "logistica", "atendimento"]);
const nameSchema = z
  .string()
  .trim()
  .min(2, "Digite o nome.")
  .max(120)
  .transform((s) => s.replace(/\s+/g, " "));
const idSchema = z.uuid();

const inviteSchema = z.object({
  email: z.email("Digite um e-mail válido.").transform(normalizeEmail),
  fullName: nameSchema,
  role: roleSchema,
  isAdmin: z.boolean(),
});

const updateSchema = z.object({
  id: idSchema,
  fullName: nameSchema,
  role: roleSchema,
  isAdmin: z.boolean(),
});

function firstIssue(error: z.ZodError) {
  return error.issues[0]?.message || MSG.invalid;
}

async function loginUrl() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!host) return "/login";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}/login`;
}

async function getTarget(id: string) {
  const { data, error } = await createAdminClient()
    .from("allowed_users")
    .select("id, email, full_name, role, is_admin, active")
    .eq("id", id)
    .maybeSingle();
  return { target: data, error };
}

// ---------------------------------------------------------------------------
// Convidar (ou reativar um e-mail removido)
// ---------------------------------------------------------------------------
export async function inviteUser(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireAdmin();
  if ("ok" in auth) return auth;

  const parsed = inviteSchema.safeParse({
    email: formData.get("email"),
    fullName: formData.get("fullName"),
    role: formData.get("role"),
    isAdmin: formData.get("isAdmin") === "on",
  });
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const input = parsed.data;
  const db = createAdminClient();

  const { data: existing, error: findError } = await db
    .from("allowed_users")
    .select("id, active")
    .eq("email", input.email)
    .maybeSingle();
  if (findError) return dbError("invite lookup", findError);
  if (existing?.active) return { ok: false, error: MSG.already };

  const values = { full_name: input.fullName, role: input.role, is_admin: input.isAdmin };
  if (existing) {
    const { error } = await db
      .from("allowed_users")
      .update({ ...values, active: true, removed_at: null, removed_by: null, invited_by: auth.admin.authId })
      .eq("id", existing.id);
    if (error) return dbError("invite reactivate", error);
    await audit("user_restored", {
      email: input.email,
      metadata: { by: auth.admin.email, via: "invite", role: input.role, is_admin: input.isAdmin },
    });
  } else {
    const { error } = await db
      .from("allowed_users")
      .insert({ ...values, email: input.email, invited_by: auth.admin.authId });
    if (error) return dbError("invite insert", error);
    await audit("user_invited", {
      email: input.email,
      metadata: { by: auth.admin.email, role: input.role, is_admin: input.isAdmin },
    });
  }

  refresh();
  return {
    ok: true,
    message: `Acesso liberado. Avise ${input.fullName.split(" ")[0]} para entrar em ${await loginUrl()} com ${input.email}: no primeiro acesso chega um código por e-mail e depois é só cadastrar o app autenticador.`,
  };
}

// ---------------------------------------------------------------------------
// Editar nome, perfil e administrador
// ---------------------------------------------------------------------------
export async function updateUser(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireAdmin();
  if ("ok" in auth) return auth;

  const parsed = updateSchema.safeParse({
    id: formData.get("id"),
    fullName: formData.get("fullName"),
    role: formData.get("role"),
    isAdmin: formData.get("isAdmin") === "on",
  });
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const input = parsed.data;

  const { target, error: findError } = await getTarget(input.id);
  if (findError) return dbError("update lookup", findError);
  if (!target || !target.active) return { ok: false, error: MSG.notFound };

  const self = target.email === auth.admin.email;
  // Evita o admin se trancar do lado de fora sem querer.
  if (self && target.is_admin && !input.isAdmin) return { ok: false, error: MSG.self };

  const { error } = await createAdminClient()
    .from("allowed_users")
    .update({ full_name: input.fullName, role: input.role, is_admin: input.isAdmin })
    .eq("id", input.id);
  if (error) return dbError("update", error);

  const changes: Record<string, { de: unknown; para: unknown }> = {};
  if (target.full_name !== input.fullName) changes.full_name = { de: target.full_name, para: input.fullName };
  if (target.role !== input.role) changes.role = { de: target.role, para: input.role };
  if (target.is_admin !== input.isAdmin) changes.is_admin = { de: target.is_admin, para: input.isAdmin };
  if (Object.keys(changes).length > 0) {
    await audit("user_updated", { email: target.email, metadata: { by: auth.admin.email, changes } });
  }

  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Resetar o app autenticador → a pessoa volta ao fluxo de primeiro acesso
// ---------------------------------------------------------------------------
export async function resetAuthenticator(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireAdmin();
  if ("ok" in auth) return auth;

  const id = idSchema.safeParse(formData.get("id"));
  if (!id.success) return { ok: false, error: MSG.invalid };

  const { target, error: findError } = await getTarget(id.data);
  if (findError) return dbError("reset lookup", findError);
  if (!target || !target.active) return { ok: false, error: MSG.notFound };
  if (target.email === auth.admin.email) return { ok: false, error: MSG.self };

  const { data: userId, error } = await createAdminClient().rpc("admin_revoke_user_auth", { p_email: target.email });
  if (error) return dbError("reset revoke", error);

  await audit("user_mfa_reset", { email: target.email, userId: userId ?? null, metadata: { by: auth.admin.email } });
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Remover = revogar acesso (só administrador)
// ---------------------------------------------------------------------------
export async function removeUser(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireAdmin();
  if ("ok" in auth) return auth;

  const id = idSchema.safeParse(formData.get("id"));
  if (!id.success) return { ok: false, error: MSG.invalid };

  const { target, error: findError } = await getTarget(id.data);
  if (findError) return dbError("remove lookup", findError);
  if (!target || !target.active) return { ok: false, error: MSG.notFound };
  if (target.email === auth.admin.email) return { ok: false, error: MSG.self };

  const db = createAdminClient();
  // 1) Tira da whitelist: a partir daqui a DAL e o RLS já barram a pessoa.
  const { error } = await db
    .from("allowed_users")
    .update({ active: false, removed_at: new Date().toISOString(), removed_by: auth.admin.email })
    .eq("id", target.id);
  if (error) return dbError("remove", error);

  // 2) Encerra sessões e apaga o app autenticador (um novo convite recomeça do zero).
  const { data: userId, error: revokeError } = await db.rpc("admin_revoke_user_auth", { p_email: target.email });
  if (revokeError) console.error("[usuarios] remove revoke", { code: revokeError.code, message: revokeError.message });

  await audit("user_removed", {
    email: target.email,
    userId: userId ?? null,
    metadata: { by: auth.admin.email, role: target.role, was_admin: target.is_admin, revoked_auth: !revokeError },
  });

  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Reativar um usuário removido (mesmo perfil de antes)
// ---------------------------------------------------------------------------
export async function restoreUser(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireAdmin();
  if ("ok" in auth) return auth;

  const id = idSchema.safeParse(formData.get("id"));
  if (!id.success) return { ok: false, error: MSG.invalid };

  const { target, error: findError } = await getTarget(id.data);
  if (findError) return dbError("restore lookup", findError);
  if (!target || target.active) return { ok: false, error: MSG.notFound };

  const { error } = await createAdminClient()
    .from("allowed_users")
    .update({ active: true, removed_at: null, removed_by: null })
    .eq("id", target.id);
  if (error) return dbError("restore", error);

  await audit("user_restored", { email: target.email, metadata: { by: auth.admin.email, via: "restore" } });
  refresh();
  return { ok: true };
}
