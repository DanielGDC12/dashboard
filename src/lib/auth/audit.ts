import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestInfo } from "./request-info";

export type AuthAuditEvent =
  | "login_denied_not_allowed"
  | "email_code_sent"
  | "email_code_failed"
  | "email_code_verified"
  | "mfa_enrolled"
  | "mfa_verified"
  | "mfa_failed"
  | "mfa_login_locked"
  | "trusted_device_created"
  | "trusted_device_used"
  | "logout"
  // Ação recusada pelo perfil (metadata.permissao)
  | "permissao_negada"
  // Tela de usuários (ações de administrador). `email` = usuário afetado;
  // quem fez fica em metadata.by.
  | "user_invited"
  | "user_updated"
  | "user_removed"
  | "user_restored"
  | "user_mfa_reset"
  // Publicações enviadas ao Iota.Hub
  | "publicacao_enviada"
  | "publicacao_falhou"
  | "publicacao_correcao_criada"
  | "publicacao_descartada"
  | "publicacao_vigencia_alterada"
  // Rascunho de território (04 · Edição de área)
  | "rascunho_editado"
  | "rascunho_item_desfeito";

/** Append-only. Never throws: an audit failure must not block login. */
export async function audit(
  event: AuthAuditEvent,
  data: { email?: string | null; userId?: string | null; metadata?: Record<string, unknown> } = {},
) {
  try {
    const { ip, userAgent } = await getRequestInfo();
    const admin = createAdminClient();
    const { error } = await admin.from("auth_audit_log").insert({
      event,
      email: data.email ?? null,
      user_id: data.userId ?? null,
      ip,
      user_agent: userAgent,
      metadata: data.metadata ?? {},
    });
    if (error) console.error("[audit] insert failed", error.message);
  } catch (err) {
    console.error("[audit] unexpected", err);
  }
}
