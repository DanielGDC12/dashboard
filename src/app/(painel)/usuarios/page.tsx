import { Suspense } from "react";
import { requireUser } from "@/lib/auth/dal";
import { pode, type Papel, type Permissao } from "@/lib/auth/permissoes";
import { listUsuarios } from "@/lib/usuarios/data";
import { plural } from "@/lib/territorio/status";
import { CarregandoTela } from "@/components/painel/carregando";
import { AvisoPerfil } from "@/components/painel/estados";
import { PageHead, SectionCard } from "@/components/territorio/ui";
import { AbasUsuarios } from "@/components/usuarios/abas";
import { ConvidarUsuario, ReativarUsuario, UsuarioAcoes } from "@/components/usuarios/acoes";
import { DataHora, MfaStatus, RoleTag, Tabela, UsuarioCell, roleLabel } from "@/components/usuarios/ui";

/**
 * Figma "10 · Usuários e auditoria" (2868:3445) › Usuários. A auditoria fica em /usuarios/auditoria.
 * Todos os usuários veem a lista; convidar, editar, resetar autenticador e
 * remover são só de administrador (checado de novo nas Server Actions).
 */
export default function UsuariosPage() {
  return (
    <main className="flex w-full flex-col gap-[22px] px-5 pb-12 pt-6 lg:px-8 lg:pt-8">
      <Suspense fallback={<UsuariosSkeleton />}>
        <Usuarios />
      </Suspense>
    </main>
  );
}

async function Usuarios() {
  const [me, usuarios] = await Promise.all([requireUser(), listUsuarios()]);
  const ativos = usuarios.filter((u) => u.active);
  const removidos = usuarios.filter((u) => !u.active);
  const admins = ativos.filter((u) => u.isAdmin).length;
  const pendentes = ativos.filter((u) => !u.hasTotp).length;
  const podeGerenciar = pode(me, "gerenciar_usuarios");

  return (
    <>
      <PageHead
        title="Usuários"
        description={[
          plural(ativos.length, "usuário com acesso", "usuários com acesso"),
          plural(admins, "administrador", "administradores"),
          pendentes > 0 ? plural(pendentes, "aguardando 1º acesso", "aguardando 1º acesso") : null,
          "app autenticador obrigatório para todos",
        ]
          .filter(Boolean)
          .join(" · ")}
        action={podeGerenciar ? <ConvidarUsuario /> : undefined}
      />

      {pode(me, "ver_auditoria") && <AbasUsuarios atual="usuarios" />}

      {!podeGerenciar && (
        <AvisoPerfil>
          Você está como <strong className="font-bold">{roleLabel(me.role)}</strong>: pode consultar quem tem acesso. Convidar, editar e remover
          usuários é só para administradores.
        </AvisoPerfil>
      )}

      <SectionCard id="com-acesso" title="Com acesso" subtitle="Quem pode entrar no Painel de Entregas">
        <Tabela
          colunas={[
            { label: "Usuário" },
            { label: "Perfil" },
            { label: "Autenticador" },
            { label: "Último acesso" },
            ...(podeGerenciar ? [{ label: "Ações", align: "right" as const, srOnly: true }] : []),
          ]}
          linhas={ativos.map((u) => {
            const self = u.email === me.email;
            return {
              key: u.id,
              celulas: [
                <UsuarioCell key="u" fullName={u.fullName} email={u.email} isAdmin={u.isAdmin} self={self} />,
                <RoleTag key="r" role={u.role} />,
                <MfaStatus key="m" ok={u.hasTotp} />,
                <DataHora key="d" iso={u.lastSignInAt} />,
                ...(podeGerenciar
                  ? [
                      <UsuarioAcoes
                        key="a"
                        self={self}
                        usuario={{
                          id: u.id,
                          email: u.email,
                          fullName: u.fullName,
                          role: u.role,
                          isAdmin: u.isAdmin,
                          hasTotp: u.hasTotp,
                        }}
                      />,
                    ]
                  : []),
              ],
            };
          })}
          vazio="Ninguém com acesso ainda"
        />
      </SectionCard>

      {removidos.length > 0 && (
        <SectionCard
          id="removidos"
          title="Removidos"
          subtitle="Sem acesso ao painel. O histórico continua na auditoria."
        >
          <Tabela
            colunas={[
              { label: "Usuário" },
              { label: "Perfil" },
              { label: "Removido em" },
              { label: "Por" },
              ...(podeGerenciar ? [{ label: "Ações", align: "right" as const, srOnly: true }] : []),
            ]}
            linhas={removidos.map((u) => ({
              key: u.id,
              celulas: [
                <UsuarioCell key="u" fullName={u.fullName} email={u.email} muted />,
                <RoleTag key="r" role={u.role} />,
                <DataHora key="d" iso={u.removedAt} vazio="—" />,
                <span key="p" className="text-texto-secundario">
                  {u.removedBy ?? "—"}
                </span>,
                ...(podeGerenciar
                  ? [
                      <ReativarUsuario
                        key="a"
                        usuario={{ id: u.id, email: u.email, fullName: u.fullName, role: u.role }}
                      />,
                    ]
                  : []),
              ],
            }))}
            vazio="Ninguém removido"
          />
        </SectionCard>
      )}

      <SectionCard id="perfis" title="Perfis e permissões" subtitle="O que cada perfil pode fazer no painel">
        <Tabela
          colunas={[{ label: "Permissão" }, ...PAPEIS.map((p) => ({ label: p.label }))]}
          linhas={PERMISSOES.map((l) => ({
            key: l.label,
            celulas: [
              <span key="l" className="font-semibold text-grafite">
                {l.label}
              </span>,
              ...PAPEIS.map((p) => <SimNao key={p.label} sim={!l.permissao || pode(p.papel, l.permissao)} />),
            ],
          }))}
          vazio=""
        />
        <p className="py-3 text-[13px] leading-[18.9px] text-texto-secundario">
          Administrador é uma marcação à parte: vale junto com qualquer perfil e libera tudo.
        </p>
      </SectionCard>
    </>
  );
}

const PAPEIS: { label: string; papel: Papel }[] = [
  { label: "Atendimento", papel: { role: "atendimento", isAdmin: false } },
  { label: "Logística", papel: { role: "logistica", isAdmin: false } },
  { label: "Gestão", papel: { role: "gestao", isAdmin: false } },
  { label: "Administrador", papel: { role: "gestao", isAdmin: true } },
];

/** Sem `permissao`: liberado a todos que têm acesso ao painel. */
const PERMISSOES: { label: string; permissao?: Permissao }[] = [
  { label: "Consultar território, assinaturas e publicações" },
  { label: "Editar áreas e o rascunho", permissao: "editar" },
  { label: "Publicar e reenviar versões", permissao: "publicar" },
  { label: "Gerenciar usuários", permissao: "gerenciar_usuarios" },
  { label: "Ver a auditoria", permissao: "ver_auditoria" },
];

function SimNao({ sim }: { sim: boolean }) {
  return sim ? <strong className="font-bold text-verde">Sim</strong> : <span className="text-desabilitado-texto">Não</span>;
}

function UsuariosSkeleton() {
  return (
    <CarregandoTela rotulo="Carregando usuários">
      <div className="flex flex-col gap-[22px]">
        <div className="border-b border-cinza pb-5">
          <div className="h-10 w-48 animate-pulse rounded-[6px] bg-cinza" />
          <div className="mt-3 h-5 w-96 max-w-full animate-pulse rounded-[6px] bg-cinza" />
        </div>
        <div className="h-[320px] animate-pulse rounded-[10px] bg-fundo-bloco" />
      </div>
    </CarregandoTela>
  );
}
