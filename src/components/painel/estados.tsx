import type { ReactNode } from "react";
import { CadeadoIcon } from "@/components/publicacoes/icons";
import { SearchIcon } from "@/components/territorio/icons";
import { PageHead } from "@/components/territorio/ui";

/*
 * Figma "12 · Estados" (2868:3921) › vazio e sem permissão.
 * Carregando fica em carregando.tsx; erro, em app/(painel)/error.tsx.
 * Sem estado e sem código de servidor: serve a server e client components.
 */

/**
 * Lista ou área sem nada para mostrar: ícone num círculo de 64 px, título,
 * explicação e o que fazer. `moldura` desenha o card (fora de um SectionCard).
 */
export function EstadoVazio({
  titulo,
  children,
  icone = <SearchIcon className="size-7" />,
  acoes,
  moldura = false,
  nivelTitulo: Titulo = "p",
}: {
  titulo: ReactNode;
  children?: ReactNode;
  icone?: ReactNode;
  acoes?: ReactNode;
  moldura?: boolean;
  nivelTitulo?: "h1" | "h2" | "p";
}) {
  return (
    <div className={`flex flex-col items-center px-6 text-center ${moldura ? "rounded-[10px] border border-borda bg-white py-14" : "py-10"}`}>
      <span aria-hidden className="grid size-16 shrink-0 place-items-center rounded-full bg-[#F2F2F2] text-[#555555]">
        {icone}
      </span>
      <Titulo className="mt-3 text-[18px] font-bold leading-[26.1px] text-grafite">{titulo}</Titulo>
      {children && <p className="mt-2.5 max-w-[400px] text-[15px] leading-[21.8px] text-texto-secundario">{children}</p>}
      {acoes && <div className="mt-[14px] flex flex-wrap justify-center gap-2.5">{acoes}</div>}
    </div>
  );
}

/** Faixa cinza com cadeado: a tela abre, mas o perfil não pode tudo nela. */
export function AvisoPerfil({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-2.5 rounded-[6px] border border-[#E0E0E0] bg-fundo-bloco px-4 py-[14px] text-[14px] leading-[20.3px] text-grafite">
      <CadeadoIcon className="size-[18px] shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/** A tela inteira é fechada para o perfil. */
export function SemPermissao({
  tela,
  titulo,
  motivo,
  perfil,
  acoes,
}: {
  /** título da página, o mesmo de quem tem acesso */
  tela: string;
  titulo: string;
  motivo: string;
  /** nome do perfil de quem está vendo ("Atendimento") */
  perfil: string;
  acoes: ReactNode;
}) {
  return (
    <>
      <PageHead title={tela} description={`Você está como ${perfil}`} />
      <EstadoVazio moldura nivelTitulo="h2" icone={<CadeadoIcon className="size-7" />} titulo={titulo} acoes={acoes}>
        {motivo}
      </EstadoVazio>
    </>
  );
}
