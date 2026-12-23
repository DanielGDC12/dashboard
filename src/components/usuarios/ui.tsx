import type { ReactNode } from "react";
import type { UserRole } from "@/lib/auth/whitelist";
import { EstadoVazio } from "@/components/painel/estados";

/* Peças da tela "10 · Usuários e auditoria" (sem estado: servem a server e client). */

export const ROLES: { value: UserRole; label: string }[] = [
  { value: "gestao", label: "Gestão" },
  { value: "logistica", label: "Logística" },
  { value: "atendimento", label: "Atendimento" },
];

/** O que cada perfil faz, em uma linha (formulário de convite e edição). */
export const ROLE_RESUMO: Record<UserRole, string> = {
  gestao: "Consulta tudo, edita o rascunho e publica.",
  logistica: "Consulta tudo e edita o rascunho. Não publica.",
  atendimento: "Só consulta: território, assinaturas e publicações.",
};

export const roleLabel = (r: UserRole) => ROLES.find((x) => x.value === r)?.label ?? r;

const TAG_BASE =
  "inline-flex h-6 items-center rounded-full px-3 text-[13px] font-semibold leading-[18px] whitespace-nowrap";

const ROLE_TAG: Record<UserRole, string> = {
  gestao: "bg-verde-claro text-verde",
  logistica: "bg-limao-claro text-[#3F4A00] ring-1 ring-inset ring-[#E3EE9E]",
  atendimento: "bg-[#E6EFF8] text-[#2F6FA8]",
};

export function RoleTag({ role }: { role: UserRole }) {
  return <span className={`${TAG_BASE} ${ROLE_TAG[role]}`}>{roleLabel(role)}</span>;
}

export function AdminTag() {
  return <span className={`${TAG_BASE} h-5 bg-grafite px-2 text-[11px] uppercase tracking-[0.5px] text-white`}>Admin</span>;
}

export function VoceTag() {
  return (
    <span className={`${TAG_BASE} h-5 border border-borda-forte px-2 text-[11px] uppercase tracking-[0.5px] text-texto-secundario`}>
      Você
    </span>
  );
}

/** Situação do app autenticador (MFA obrigatório para todos). */
export function MfaStatus({ ok }: { ok: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-[14px]">
      <span aria-hidden className={`size-[9px] rounded-full ${ok ? "bg-verde" : "bg-atencao"}`} />
      {ok ? "Configurado" : <span className="text-atencao-texto">Aguardando 1º acesso</span>}
    </span>
  );
}

const dateTime = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function DataHora({ iso, vazio = "Nunca" }: { iso: string | null; vazio?: string }) {
  if (!iso) return <span className="text-desabilitado-texto">{vazio}</span>;
  return (
    <time dateTime={iso} className="whitespace-nowrap tabular-nums">
      {dateTime.format(new Date(iso)).replace(",", " ·")}
    </time>
  );
}

/** Nome (ou e-mail) em cima, e-mail embaixo, com as etiquetas Admin / Você. */
export function UsuarioCell({
  fullName,
  email,
  isAdmin,
  self,
  muted,
}: {
  fullName: string | null;
  email: string;
  isAdmin?: boolean;
  self?: boolean;
  muted?: boolean;
}) {
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <strong className={`text-[15px] font-bold leading-[21.8px] ${muted ? "text-texto-secundario" : "text-grafite"}`}>
          {fullName || email}
        </strong>
        {isAdmin && <AdminTag />}
        {self && <VoceTag />}
      </div>
      {fullName && <p className="text-[13px] leading-[18.9px] text-texto-secundario">{email}</p>}
    </div>
  );
}

export type Coluna = { label: string; align?: "left" | "right"; srOnly?: boolean };

/**
 * Tabela no padrão do painel: header em pílula #EEE e linhas com divisória.
 * Sem linhas, mostra `vazio` no lugar dela (texto = só o título do estado vazio).
 */
export function Tabela({
  colunas,
  linhas,
  vazio,
}: {
  colunas: Coluna[];
  linhas: { key: string; celulas: ReactNode[] }[];
  vazio: ReactNode;
}) {
  if (linhas.length === 0) return typeof vazio === "string" ? <EstadoVazio titulo={vazio} /> : vazio;

  return (
    <div className="-mx-5 overflow-x-auto px-5">
      <table className="w-full min-w-[760px] border-separate border-spacing-0 text-left">
        <thead>
          <tr>
            {colunas.map((c, i) => (
              <th
                key={i}
                scope="col"
                className={`h-[34px] bg-cinza px-3 text-[13px] font-bold uppercase leading-4 tracking-[0.3px] text-grafite first:rounded-l-[17px] first:pl-[18px] last:rounded-r-[17px] ${
                  c.align === "right" ? "text-right" : ""
                }`}
              >
                {c.srOnly ? <span className="sr-only">{c.label}</span> : c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => (
            <tr key={l.key}>
              {l.celulas.map((cel, i) => (
                <td
                  key={i}
                  className={`h-[64px] border-b border-[#EFEFEF] px-3 py-2 text-[14px] leading-[20.3px] first:pl-[18px] ${
                    colunas[i]?.align === "right" ? "text-right" : ""
                  }`}
                >
                  {cel}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
