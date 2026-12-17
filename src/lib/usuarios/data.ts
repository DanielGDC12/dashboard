import "server-only";
import { requireUser } from "@/lib/auth/dal";
import type { UserRole } from "@/lib/auth/whitelist";
import { createAdminClient } from "@/lib/supabase/admin";

/*
 * Tela "10 · Usuários e auditoria" — leitura da whitelist com último acesso e
 * situação do app autenticador (RPC public.admin_list_users, só service role).
 * Qualquer usuário logado vê a lista; as ações são só de administrador
 * (checadas de novo em cada Server Action).
 */

export type Usuario = {
  id: string;
  email: string;
  fullName: string | null;
  role: UserRole;
  isAdmin: boolean;
  active: boolean;
  createdAt: string;
  removedAt: string | null;
  removedBy: string | null;
  lastSignInAt: string | null;
  hasTotp: boolean;
};

type Row = {
  id: string;
  email: string;
  full_name: string | null;
  role: UserRole;
  is_admin: boolean;
  active: boolean;
  created_at: string;
  removed_at: string | null;
  removed_by: string | null;
  last_sign_in_at: string | null;
  has_totp: boolean;
};

export async function listUsuarios(): Promise<Usuario[]> {
  await requireUser();
  const { data, error } = await createAdminClient().rpc("admin_list_users");
  if (error) throw new Error(`admin_list_users falhou: ${error.message}`);
  return ((data ?? []) as Row[]).map((r) => ({
    id: r.id,
    email: r.email,
    fullName: r.full_name,
    role: r.role,
    isAdmin: r.is_admin,
    active: r.active,
    createdAt: r.created_at,
    removedAt: r.removed_at,
    removedBy: r.removed_by,
    lastSignInAt: r.last_sign_in_at,
    hasTotp: r.has_totp,
  }));
}
