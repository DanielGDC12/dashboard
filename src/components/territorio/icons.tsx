/*
 * Ícones do Painel de Entregas (Figma › Assets › icon/05–13), desenhados em SVG
 * com currentColor, no mesmo padrão dos ícones já usados no header e no menu.
 */
type P = { className?: string };

/** icon/08 — separador entre níveis (16 px) */
export function ChevronRightIcon({ className = "size-4" }: P) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className={className} fill="none">
      <path d="M6 3.5 10.5 8 6 12.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** icon/07 — abre a lista de irmãos do nível (14 px) */
export function ChevronDownIcon({ className = "size-3.5" }: P) {
  return (
    <svg viewBox="0 0 14 14" aria-hidden className={className} fill="none">
      <path d="M3 5.25 7 9.25l4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** icon/12 — lupa da busca (20 px) */
export function SearchIcon({ className = "size-5" }: P) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden className={className} fill="none" stroke="currentColor" strokeWidth="1.8">
      <circle cx="8.75" cy="8.75" r="5.75" />
      <path d="m13 13 4.25 4.25" strokeLinecap="round" />
    </svg>
  );
}

/** icon/13 — exportar (16 px) */
export function DownloadIcon({ className = "size-4" }: P) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className={className} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 2.5v7.5M4.75 7 8 10.25 11.25 7M2.5 13.5h11" />
    </svg>
  );
}

/** icon/10 e icon/11 — zoom do mapa (18 px) */
export function PlusIcon({ className = "size-[18px]" }: P) {
  return (
    <svg viewBox="0 0 18 18" aria-hidden className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M9 3.5v11M3.5 9h11" />
    </svg>
  );
}
export function MinusIcon({ className = "size-[18px]" }: P) {
  return (
    <svg viewBox="0 0 18 18" aria-hidden className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M3.5 9h11" />
    </svg>
  );
}

export function CheckIcon({ className = "size-3" }: P) {
  return (
    <svg viewBox="0 0 12 12" aria-hidden className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="m2.5 6.25 2.25 2.25L9.5 3.75" />
    </svg>
  );
}
