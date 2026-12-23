import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { audit } from "./audit";
import { pode, SEM_PERMISSAO, type Permissao } from "./permissoes";
import { findAllowedUser, type AllowedUser } from "./whitelist";

export type SessionState =
  | { status: "anonymous" }
  | { status: "not_allowed"; email: string }
  | { status: "needs_mfa"; userId: string; email: string }
  | { status: "authenticated"; user: AllowedUser & { authId: string } };

/**
 * Single source of truth for "who is this request?".
 * Session must exist (verified JWT) + e-mail in whitelist + aal2 (código do app
 * autenticador verificado). O "computador lembrado" não pula o MFA.
 */
export const getSessionState = cache(async (): Promise<SessionState> => {
  // Per-request by nature (session expiry checks use Date.now()): never prerender.
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return { status: "anonymous" };

  const email = typeof claims.email === "string" ? claims.email : "";
  const allowed = email ? await findAllowedUser(email) : null;
  if (!allowed) return { status: "not_allowed", email };

  if (claims.aal === "aal2") {
    return { status: "authenticated", user: { ...allowed, authId: claims.sub } };
  }
  return { status: "needs_mfa", userId: claims.sub, email };
});

/** Use in every protected page, layout section and Server Action. */
export async function requireUser() {
  const state = await getSessionState();
  if (state.status !== "authenticated") redirect("/login");
  return state.user;
}

export type Autorizacao =
  | { ok: true; user: AllowedUser & { authId: string } }
  | { ok: false; erro: string };

/**
 * Para Server Actions que gravam: exige login E a permissão do perfil. A tela
 * esconde o botão, mas a action pode ser chamada por POST direto.
 */
export async function autorizar(permissao: Permissao): Promise<Autorizacao> {
  const user = await requireUser();
  if (pode(user, permissao)) return { ok: true, user };
  await audit("permissao_negada", { email: user.email, userId: user.authId, metadata: { permissao, role: user.role } });
  return { ok: false, erro: SEM_PERMISSAO[permissao] };
}
