import type { UserRole } from "./whitelist";

/*
 * Permissões por perfil (Figma "10 · Usuários e auditoria" › matriz de perfis).
 *
 * Fonte única para as Server Actions (`autorizar`, em dal.ts) e para as telas.
 * O banco repete as mesmas regras no RLS (public.pode_editar / pode_publicar,
 * migration 20261223140000_permissoes_por_perfil.sql): mudou aqui, mude lá.
 *
 * Sem "server-only": funções puras, usadas também nos testes.
 */

export type Permissao = "editar" | "publicar" | "gerenciar_usuarios" | "ver_auditoria";

/** Perfis com cada permissão. Administrador (flag à parte do perfil) pode tudo. */
const PERFIS: Record<Permissao, readonly UserRole[]> = {
  editar: ["gestao", "logistica"],
  publicar: ["gestao"],
  gerenciar_usuarios: [],
  ver_auditoria: [],
};

export type Papel = { role: UserRole; isAdmin: boolean };

export function pode(user: Papel, permissao: Permissao): boolean {
  return user.isAdmin || PERFIS[permissao].includes(user.role);
}

/** Mensagem de quem tentou sem permissão. */
export const SEM_PERMISSAO: Record<Permissao, string> = {
  editar: "Seu perfil só permite consulta. Peça a alteração a alguém da Gestão ou da Logística.",
  publicar: "Só a Gestão e os administradores publicam versões.",
  gerenciar_usuarios: "Só administradores podem gerenciar usuários.",
  ver_auditoria: "Só administradores podem ver a auditoria.",
};

/** Texto dos links que levam ao rascunho, conforme o que a pessoa pode fazer lá. */
export function rotuloRevisao(user: Papel): string {
  if (pode(user, "publicar")) return "Revisar e publicar";
  return pode(user, "editar") ? "Revisar" : "Ver alterações";
}
