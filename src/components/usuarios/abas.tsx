import Link from "next/link";

const ABAS = [
  { key: "usuarios", label: "Usuários", href: "/usuarios" },
  { key: "auditoria", label: "Auditoria", href: "/usuarios/auditoria" },
] as const;

/** Abas da tela 10. Só aparecem para quem pode ver a auditoria. */
export function AbasUsuarios({ atual }: { atual: (typeof ABAS)[number]["key"] }) {
  return (
    <nav aria-label="Usuários e auditoria" className="flex gap-6 border-b border-borda">
      {ABAS.map((a) => (
        <Link
          key={a.key}
          href={a.href}
          aria-current={a.key === atual ? "page" : undefined}
          className={`-mb-px border-b-[3px] pb-2.5 text-[15px] leading-[21.8px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde ${
            a.key === atual ? "border-verde font-bold text-verde" : "border-transparent font-semibold text-texto-secundario hover:text-grafite"
          }`}
        >
          {a.label}
        </Link>
      ))}
    </nav>
  );
}
