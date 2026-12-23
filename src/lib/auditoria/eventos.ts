import type { AuthAuditEvent } from "@/lib/auth/audit";
import { SEM_PERMISSAO, type Permissao } from "../auth/permissoes.ts";

/*
 * Aba "Auditoria" (Figma 10): traduz cada linha de auth_audit_log para texto.
 * Funções puras; a leitura fica em data.ts.
 */

export type GrupoAuditoria = "acesso" | "usuarios" | "rascunho" | "publicacoes";

type Evento = { grupo: GrupoAuditoria; titulo: string; alerta?: boolean };

export const EVENTOS: Record<AuthAuditEvent, Evento> = {
  login_denied_not_allowed: { grupo: "acesso", titulo: "Login negado: e-mail sem acesso", alerta: true },
  email_code_sent: { grupo: "acesso", titulo: "Código de acesso enviado por e-mail" },
  email_code_failed: { grupo: "acesso", titulo: "Falha ao enviar o código por e-mail", alerta: true },
  email_code_verified: { grupo: "acesso", titulo: "Código do e-mail confirmado" },
  mfa_enrolled: { grupo: "acesso", titulo: "App autenticador cadastrado" },
  mfa_verified: { grupo: "acesso", titulo: "Entrou no painel" },
  mfa_failed: { grupo: "acesso", titulo: "Código do autenticador errado", alerta: true },
  mfa_login_locked: { grupo: "acesso", titulo: "Login bloqueado por excesso de tentativas", alerta: true },
  trusted_device_created: { grupo: "acesso", titulo: "E-mail lembrado neste computador" },
  trusted_device_used: { grupo: "acesso", titulo: "Login em computador lembrado" },
  logout: { grupo: "acesso", titulo: "Saiu do painel" },
  permissao_negada: { grupo: "acesso", titulo: "Ação recusada pelo perfil", alerta: true },
  user_invited: { grupo: "usuarios", titulo: "Usuário convidado" },
  user_updated: { grupo: "usuarios", titulo: "Usuário editado" },
  user_removed: { grupo: "usuarios", titulo: "Acesso removido" },
  user_restored: { grupo: "usuarios", titulo: "Acesso reativado" },
  user_mfa_reset: { grupo: "usuarios", titulo: "Autenticador resetado" },
  rascunho_editado: { grupo: "rascunho", titulo: "Rascunho editado" },
  rascunho_item_desfeito: { grupo: "rascunho", titulo: "Alteração desfeita no rascunho" },
  publicacao_vigencia_alterada: { grupo: "rascunho", titulo: "Data de vigência alterada" },
  publicacao_descartada: { grupo: "rascunho", titulo: "Rascunho descartado" },
  publicacao_correcao_criada: { grupo: "rascunho", titulo: "Correção criada" },
  publicacao_enviada: { grupo: "publicacoes", titulo: "Versão publicada" },
  publicacao_falhou: { grupo: "publicacoes", titulo: "Falha ao publicar", alerta: true },
};

export const GRUPOS: { key: GrupoAuditoria; label: string }[] = [
  { key: "acesso", label: "Acesso" },
  { key: "usuarios", label: "Usuários" },
  { key: "rascunho", label: "Rascunho" },
  { key: "publicacoes", label: "Publicações" },
];

export const eventosDoGrupo = (g: GrupoAuditoria) =>
  (Object.keys(EVENTOS) as AuthAuditEvent[]).filter((e) => EVENTOS[e].grupo === g);

const PERFIL: Record<string, string> = { gestao: "Gestão", logistica: "Logística", atendimento: "Atendimento" };
const CAMPO: Record<string, string> = { full_name: "nome", role: "perfil", is_admin: "administrador" };

function valor(v: unknown): string {
  if (typeof v === "boolean") return v ? "sim" : "não";
  if (v == null || v === "") return "vazio";
  return PERFIL[String(v)] ?? String(v);
}

const dataBr = (iso: string) => iso.split("-").reverse().join("/");
const itens = (n: unknown) => `${n} ${n === 1 ? "alteração" : "alterações"}`;

export type LinhaDescrita = {
  titulo: string;
  detalhe: string | null;
  alerta: boolean;
  /** Quem fez a ação. */
  quem: string | null;
  /** Usuário afetado, quando não é quem fez. */
  afetado: string | null;
  publicacaoId: number | null;
  /** Só versões enviadas ganham link: um rascunho pode ter sido descartado depois. */
  versaoEnviada: boolean;
};

export function descreverEvento(event: string, email: string | null, metadata: Record<string, unknown> | null): LinhaDescrita {
  const m = metadata ?? {};
  // Evento que o código não conhece (ex.: versão mais nova gravou): mostra o nome cru.
  const e: Evento = EVENTOS[event as AuthAuditEvent] ?? { grupo: "acesso", titulo: event };
  const por = typeof m.by === "string" ? m.by : null;
  const id = Number(m.publicacaoId);
  return {
    titulo: event === "publicacao_enviada" && m.reprocesso ? "Versão reenviada" : e.titulo,
    detalhe: detalhar(event, m),
    alerta: e.alerta === true,
    quem: por ?? email,
    afetado: por ? email : null,
    publicacaoId: Number.isInteger(id) && id > 0 ? id : null,
    versaoEnviada: e.grupo === "publicacoes",
  };
}

function detalhar(event: string, m: Record<string, unknown>): string | null {
  switch (event) {
    case "permissao_negada":
      return SEM_PERMISSAO[m.permissao as Permissao] ?? null;
    case "user_invited":
      return `Perfil ${valor(m.role)}${m.is_admin ? " · administrador" : ""}`;
    case "user_updated": {
      const c = (m.changes ?? {}) as Record<string, { de: unknown; para: unknown }>;
      return Object.entries(c).map(([k, v]) => `${CAMPO[k] ?? k}: ${valor(v.de)} → ${valor(v.para)}`).join(" · ") || null;
    }
    case "rascunho_editado":
      return typeof m.alterados === "number" ? itens(m.alterados) : null;
    case "rascunho_item_desfeito":
      return typeof m.itensRestantes === "number" ? `${itens(m.itensRestantes)} no rascunho` : null;
    case "publicacao_vigencia_alterada":
      return typeof m.vigencia === "string" ? `Passa a valer em ${dataBr(m.vigencia)}` : null;
    case "publicacao_descartada":
      return typeof m.itens === "number" ? itens(m.itens) : null;
    case "publicacao_correcao_criada":
      return m.origem ? `Corrige a v${m.origem}` : null;
    case "publicacao_enviada":
      return typeof m.aplicarAPartirDe === "string" ? `Passa a valer em ${dataBr(m.aplicarAPartirDe)}` : null;
    case "publicacao_falhou":
      return typeof m.erro === "string" ? m.erro : null;
    default:
      return null;
  }
}

/** Só o que aparece em e-mail: evita que a busca injete sintaxe no filtro do PostgREST. */
export const limparBusca = (q: string) => q.toLowerCase().replace(/[^a-z0-9@.+_-]/g, "").slice(0, 80);
