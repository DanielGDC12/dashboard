"use client";

import { useActionState, useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  inviteUser,
  removeUser,
  resetAuthenticator,
  restoreUser,
  updateUser,
  type ActionState,
} from "@/app/(painel)/usuarios/actions";
import type { UserRole } from "@/lib/auth/whitelist";
import { pillClass } from "@/components/territorio/ui";
import { Dialog, FormError } from "./dialog";
import { ROLES, ROLE_RESUMO } from "./ui";

export type UsuarioResumo = {
  id: string;
  email: string;
  fullName: string | null;
  role: UserRole;
  isAdmin: boolean;
  hasTotp: boolean;
};

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;

/** Envolve a Server Action para rodar `onOk` (ex.: fechar o modal) quando der certo. */
function useAction(action: Action, onOk?: () => void) {
  return useActionState<ActionState, FormData>(async (prev, formData) => {
    const result = await action(prev, formData);
    if (result?.ok) onOk?.();
    return result;
  }, null);
}

// ---------------------------------------------------------------------------
// Convidar usuário
// ---------------------------------------------------------------------------
export function ConvidarUsuario() {
  const [open, setOpen] = useState(false);
  const [round, setRound] = useState(0);
  return (
    <>
      <button
        type="button"
        className={pillClass("destaque")}
        onClick={() => {
          setRound((r) => r + 1);
          setOpen(true);
        }}
      >
        + Convidar usuário
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Convidar usuário"
        description="A pessoa entra com este e-mail e, no primeiro acesso, cadastra o app autenticador."
      >
        <UsuarioForm key={round} mode="invite" onClose={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

// ---------------------------------------------------------------------------
// Formulário (convite e edição)
// ---------------------------------------------------------------------------
function UsuarioForm({
  mode,
  usuario,
  self,
  onClose,
}: {
  mode: "invite" | "edit";
  usuario?: UsuarioResumo;
  self?: boolean;
  onClose: () => void;
}) {
  // Convite fica aberto mostrando a orientação; edição fecha ao salvar.
  const [state, formAction, pending] = useAction(
    mode === "invite" ? inviteUser : updateUser,
    mode === "edit" ? onClose : undefined,
  );

  if (mode === "invite" && state?.ok) {
    return (
      <div className="flex flex-col gap-5">
        <p role="status" className="rounded-[8px] border-l-4 border-verde bg-verde-claro px-4 py-3 text-[14px] leading-[20.3px]">
          {state.message}
        </p>
        <div className="flex justify-end">
          <button type="button" className={pillClass("primario")} onClick={onClose}>
            Fechar
          </button>
        </div>
      </div>
    );
  }

  const lockAdmin = mode === "edit" && self && usuario?.isAdmin;

  return (
    <form action={formAction} className="flex flex-col gap-5">
      {usuario && <input type="hidden" name="id" value={usuario.id} />}

      <Campo label="Nome">
        <input
          name="fullName"
          required
          minLength={2}
          maxLength={120}
          defaultValue={usuario?.fullName ?? ""}
          autoComplete="off"
          className={INPUT}
        />
      </Campo>

      {mode === "invite" ? (
        <Campo label="E-mail">
          <input name="email" type="email" required autoComplete="off" spellCheck={false} className={INPUT} />
        </Campo>
      ) : (
        <Campo label="E-mail">
          <p className="flex h-11 items-center rounded-[8px] bg-fundo-bloco px-3 text-[15px] text-texto-secundario">
            {usuario?.email}
          </p>
        </Campo>
      )}

      <fieldset>
        <legend className={LABEL}>Perfil</legend>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {ROLES.map((r) => (
            <label
              key={r.value}
              className="flex h-11 cursor-pointer items-center justify-center rounded-full border border-borda-forte text-[15px] font-semibold transition has-checked:border-verde has-checked:bg-verde has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-verde"
            >
              <input
                type="radio"
                name="role"
                value={r.value}
                required
                defaultChecked={(usuario?.role ?? "atendimento") === r.value}
                className="sr-only"
              />
              {r.label}
            </label>
          ))}
        </div>
        <ul className="mt-2.5 flex flex-col gap-0.5 text-[13px] leading-[18.9px] text-texto-secundario">
          {ROLES.map((r) => (
            <li key={r.value}>
              <strong className="font-semibold text-grafite">{r.label}:</strong> {ROLE_RESUMO[r.value]}
            </li>
          ))}
        </ul>
      </fieldset>

      <label className={`flex items-start gap-3 rounded-[8px] border border-borda p-3 ${lockAdmin ? "opacity-70" : "cursor-pointer"}`}>
        <input
          type="checkbox"
          name="isAdmin"
          defaultChecked={usuario?.isAdmin ?? false}
          disabled={lockAdmin}
          className="mt-0.5 size-[18px] accent-verde"
        />
        {/* checkbox desabilitado não vai no POST: mantém o admin */}
        {lockAdmin && <input type="hidden" name="isAdmin" value="on" />}
        <span className="text-[14px] leading-[20.3px]">
          <strong className="block text-[15px] font-bold">Administrador</strong>
          <span className="text-texto-secundario">
            {lockAdmin
              ? "Você não pode tirar o seu próprio acesso de administrador."
              : "Pode tudo no painel, em qualquer perfil: edita, publica, gerencia usuários e vê a auditoria."}
          </span>
        </span>
      </label>

      {state && !state.ok && <FormError>{state.error}</FormError>}

      <div className="flex flex-wrap justify-end gap-3">
        <button type="button" className={pillClass("neutro")} onClick={onClose}>
          Cancelar
        </button>
        <button type="submit" disabled={pending} className={pillClass("primario")}>
          {pending ? "Salvando…" : mode === "invite" ? "Liberar acesso" : "Salvar"}
        </button>
      </div>
    </form>
  );
}

const LABEL = "text-[12px] font-bold uppercase leading-[17.4px] tracking-[0.6px] text-texto-secundario";
const INPUT =
  "mt-2 h-11 w-full rounded-[8px] border border-borda-forte bg-white px-3 text-[15px] text-grafite outline-none transition focus:border-verde focus:ring-2 focus:ring-verde/20";

function Campo({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className={LABEL}>{label}</span>
      {children}
    </label>
  );
}

// ---------------------------------------------------------------------------
// Confirmação (remover, resetar, reativar)
// ---------------------------------------------------------------------------
function ConfirmForm({
  action,
  id,
  children,
  confirmLabel,
  pendingLabel,
  variant,
  onClose,
}: {
  action: Action;
  id: string;
  children: ReactNode;
  confirmLabel: string;
  pendingLabel: string;
  variant: "perigo" | "primario";
  onClose: () => void;
}) {
  const [state, formAction, pending] = useAction(action, onClose);
  return (
    <form action={formAction} className="flex flex-col gap-5">
      <input type="hidden" name="id" value={id} />
      <div className="text-[15px] leading-[21.8px]">{children}</div>
      {state && !state.ok && <FormError>{state.error}</FormError>}
      <div className="flex flex-wrap justify-end gap-3">
        <button type="button" className={pillClass("neutro")} onClick={onClose}>
          Cancelar
        </button>
        <button type="submit" disabled={pending} className={pillClass(variant)}>
          {pending ? pendingLabel : confirmLabel}
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Ações por linha (menu ⋯) — só aparece para administradores
// ---------------------------------------------------------------------------
type Modal = "edit" | "reset" | "remove" | null;

export function UsuarioAcoes({ usuario, self }: { usuario: UsuarioResumo; self: boolean }) {
  const [modal, setModal] = useState<Modal>(null);
  const [round, setRound] = useState(0);
  const nome = usuario.fullName || usuario.email;
  const abrir = (m: Modal) => {
    setRound((r) => r + 1);
    setModal(m);
  };
  const fechar = () => setModal(null);

  return (
    <>
      <Menu
        label={`Ações para ${nome}`}
        itens={[
          { label: "Editar", onSelect: () => abrir("edit") },
          {
            label: "Resetar autenticador",
            onSelect: () => abrir("reset"),
            disabled: self || !usuario.hasTotp,
            hint: self ? "Peça a outro administrador" : !usuario.hasTotp ? "Ainda não cadastrado" : undefined,
          },
          {
            label: "Remover acesso",
            onSelect: () => abrir("remove"),
            danger: true,
            disabled: self,
            hint: self ? "Peça a outro administrador" : undefined,
          },
        ]}
      />

      <Dialog open={modal === "edit"} onClose={fechar} title="Editar usuário">
        <UsuarioForm key={round} mode="edit" usuario={usuario} self={self} onClose={fechar} />
      </Dialog>

      <Dialog open={modal === "reset"} onClose={fechar} title="Resetar autenticador?">
        <ConfirmForm
          key={round}
          action={resetAuthenticator}
          id={usuario.id}
          confirmLabel="Resetar autenticador"
          pendingLabel="Resetando…"
          variant="primario"
          onClose={fechar}
        >
          <p>
            <strong>{nome}</strong> sai de todas as sessões e, no próximo login, recebe um código por e-mail e cadastra
            o app autenticador de novo. Use quando a pessoa trocou ou perdeu o celular.
          </p>
        </ConfirmForm>
      </Dialog>

      <Dialog open={modal === "remove"} onClose={fechar} title="Remover acesso?">
        <ConfirmForm
          key={round}
          action={removeUser}
          id={usuario.id}
          confirmLabel="Remover acesso"
          pendingLabel="Removendo…"
          variant="perigo"
          onClose={fechar}
        >
          <p>
            <strong>{nome}</strong> ({usuario.email}) perde o acesso ao painel agora: as sessões são encerradas e o app
            autenticador é apagado.
          </p>
          <p className="mt-2 text-[14px] text-texto-secundario">
            O histórico e a autoria das publicações continuam na auditoria. Dá para reativar depois.
          </p>
        </ConfirmForm>
      </Dialog>
    </>
  );
}

export function ReativarUsuario({ usuario }: { usuario: Pick<UsuarioResumo, "id" | "email" | "fullName" | "role"> }) {
  const [open, setOpen] = useState(false);
  const [round, setRound] = useState(0);
  const nome = usuario.fullName || usuario.email;
  return (
    <>
      <button
        type="button"
        className={pillClass("neutro")}
        onClick={() => {
          setRound((r) => r + 1);
          setOpen(true);
        }}
      >
        Reativar
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Reativar acesso?">
        <ConfirmForm
          key={round}
          action={restoreUser}
          id={usuario.id}
          confirmLabel="Reativar"
          pendingLabel="Reativando…"
          variant="primario"
          onClose={() => setOpen(false)}
        >
          <p>
            <strong>{nome}</strong> volta a ter acesso com o mesmo perfil. No próximo login recebe um código por e-mail
            e cadastra o app autenticador de novo.
          </p>
        </ConfirmForm>
      </Dialog>
    </>
  );
}

// ---------------------------------------------------------------------------
// Menu ⋯ (popover nativo: fica na top layer, não é cortado pelo scroll da tabela)
// ---------------------------------------------------------------------------
type MenuItem = { label: string; onSelect: () => void; danger?: boolean; disabled?: boolean; hint?: string };

function Menu({ label, itens }: { label: string; itens: MenuItem[] }) {
  const id = useId();
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [aberto, setAberto] = useState(false);

  // Posição fixa colada no botão; fecha se a página rolar.
  useEffect(() => {
    if (!aberto) return;
    const p = pop.current;
    const b = btn.current;
    if (!p || !b) return;
    const r = b.getBoundingClientRect();
    p.style.right = `${Math.max(8, window.innerWidth - r.right)}px`;
    const below = r.bottom + 6 + p.offsetHeight <= window.innerHeight - 8;
    p.style.top = below ? `${r.bottom + 6}px` : `${Math.max(8, r.top - 6 - p.offsetHeight)}px`;
    p.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    const close = () => p.hidePopover();
    window.addEventListener("scroll", close, { passive: true, capture: true });
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, { capture: true });
      window.removeEventListener("resize", close);
    };
  }, [aberto]);

  return (
    <>
      <button
        ref={btn}
        type="button"
        popoverTarget={id}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={aberto}
        className="inline-grid size-[34px] cursor-pointer place-items-center rounded-full border border-borda-forte bg-white text-grafite transition hover:bg-fundo-bloco focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde"
      >
        <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="currentColor">
          <circle cx="3" cy="8" r="1.5" />
          <circle cx="8" cy="8" r="1.5" />
          <circle cx="13" cy="8" r="1.5" />
        </svg>
      </button>
      <div
        ref={pop}
        id={id}
        popover="auto"
        role="menu"
        aria-label={label}
        onToggle={(e) => setAberto(e.newState === "open")}
        className="fixed inset-auto m-0 min-w-[230px] rounded-[10px] border border-borda bg-white p-1.5 text-left shadow-[0_8px_24px_rgba(0,0,0,0.12)]"
      >
        {itens.map((it) => (
          <button
            key={it.label}
            type="button"
            role="menuitem"
            disabled={it.disabled}
            onClick={() => {
              pop.current?.hidePopover();
              it.onSelect();
            }}
            className={`flex w-full cursor-pointer flex-col items-start rounded-[6px] px-3 py-2 text-left text-[14px] font-semibold leading-[20px] hover:bg-fundo-bloco focus-visible:bg-fundo-bloco focus-visible:outline-none disabled:cursor-not-allowed disabled:hover:bg-transparent ${
              it.disabled ? "text-desabilitado-texto" : it.danger ? "text-erro" : "text-grafite"
            }`}
          >
            {it.label}
            {it.hint && <span className="text-[12px] font-normal text-desabilitado-texto">{it.hint}</span>}
          </button>
        ))}
      </div>
    </>
  );
}
