/*
 * Ícones das telas de Publicações — Figma › Assets (icon/01, 21, 26–38).
 * Traços copiados dos SVGs exportados; cor via currentColor (padrão do painel).
 */
type P = { className?: string };

const S = { fill: "none", stroke: "currentColor", strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

/** icon/01 — check do passo concluído (13 px, branco) */
export function CheckPassoIcon({ className = "size-[13px]" }: P) {
  return (
    <svg viewBox="0 0 13 13" aria-hidden className={className} {...S} strokeWidth="1.625">
      <path d="M2.70833 6.5L5.41667 9.20833L10.2917 3.79167" />
    </svg>
  );
}

/** icon/36 — X do passo com falha (13 px, branco) */
export function XPassoIcon({ className = "size-[13px]" }: P) {
  return (
    <svg viewBox="0 0 13 13" aria-hidden className={className} {...S} strokeWidth="1.625">
      <path d="M3.25 3.25L9.75 9.75M9.75 3.25L3.25 9.75" />
    </svg>
  );
}

/** icon/26 — seta "Voltar" (14 px) */
export function VoltarIcon({ className = "size-3.5" }: P) {
  return (
    <svg viewBox="0 0 14 14" aria-hidden className={className} {...S} strokeWidth="1.28333">
      <path d="M11.0833 7H2.91667M6.41667 10.5L2.91667 7L6.41667 3.5" />
    </svg>
  );
}

/** icon/27 — "!" do alerta (12 px) */
export function AlertaIcon({ className = "size-3" }: P) {
  return (
    <svg viewBox="0 0 12 12" aria-hidden className={className} {...S} strokeWidth="1.5">
      <path d="M6 3.5V6.5M6 8.5V8.75" />
    </svg>
  );
}

/** icon/29 — informação (16 × 18) */
export function InfoIcon({ className = "h-[18px] w-[16.2px]" }: P) {
  return (
    <svg viewBox="0 0 16.2 18" aria-hidden className={className} {...S} strokeWidth="1.35">
      <path d="M14.175 9C14.175 12.3551 11.4551 15.075 8.1 15.075C4.74487 15.075 2.025 12.3551 2.025 9C2.025 5.64487 4.74487 2.925 8.1 2.925C11.4551 2.925 14.175 5.64487 14.175 9Z" />
      <path d="M8.1 8.325V11.7M8.1 6.3V6.6375" />
    </svg>
  );
}

const card = (paths: string[], className = "size-5") => (
  <svg viewBox="0 0 20 20" aria-hidden className={className} {...S} strokeWidth="1.66667">
    {paths.map((d) => (
      <path key={d} d={d} />
    ))}
  </svg>
);

/** icon/21 — calendário */
export const CalendarioIcon = ({ className }: P) =>
  card(
    [
      "M4.16667 4.16667H15.8333C16.7538 4.16667 17.5 4.91286 17.5 5.83333V15.8333C17.5 16.7538 16.7538 17.5 15.8333 17.5H4.16667C3.24619 17.5 2.5 16.7538 2.5 15.8333V5.83333C2.5 4.91286 3.24619 4.16667 4.16667 4.16667Z",
      "M2.5 8.33333H17.5M6.66667 2.5V5.83333M13.3333 2.5V5.83333",
    ],
    className,
  );

/** icon/28 — pessoas (impacto nos assinantes) */
export const PessoasIcon = ({ className }: P) =>
  card(
    [
      "M10.4167 6.66667C10.4167 8.2775 9.11083 9.58333 7.5 9.58333C5.88917 9.58333 4.58333 8.2775 4.58333 6.66667C4.58333 5.05584 5.88917 3.75 7.5 3.75C9.11083 3.75 10.4167 5.05584 10.4167 6.66667Z",
      "M2.08333 16.6667C2.91667 13.75 5 12.0833 7.5 12.0833C10 12.0833 12.0833 13.75 12.9167 16.6667M13.3333 3.75C14.1069 3.75 14.8487 4.05729 15.3957 4.60427C15.9427 5.15125 16.25 5.89312 16.25 6.66667C16.25 7.44021 15.9427 8.18208 15.3957 8.72906C14.8487 9.27604 14.1069 9.58333 13.3333 9.58333M15.4167 12.0833C16.75 12.75 17.6667 14.3333 17.9167 16.6667",
    ],
    className,
  );

/** icon/30 — publicar (seta para cima) */
export const PublicarIcon = ({ className }: P) => card(["M10 17.5V7.5M5.83333 11.6667L10 7.5L14.1667 11.6667M16.6667 2.5L3.33333 2.5"], className);

/** icon/31 — cadeado (trilha imutável) */
export const CadeadoIcon = ({ className }: P) =>
  card(
    [
      "M5.83333 9.16667H14.1667C15.0871 9.16667 15.8333 9.91286 15.8333 10.8333V15.8333C15.8333 16.7538 15.0871 17.5 14.1667 17.5H5.83333C4.91286 17.5 4.16667 16.7538 4.16667 15.8333V10.8333C4.16667 9.91286 4.91286 9.16667 5.83333 9.16667Z",
      "M6.66667 9.16667V5.83333C6.66667 4.94928 7.01786 4.10143 7.64298 3.47631C8.2681 2.85119 9.11595 2.5 10 2.5C10.8841 2.5 11.7319 2.85119 12.357 3.47631C12.9821 4.10143 13.3333 4.94928 13.3333 5.83333V9.16667",
    ],
    className,
  );

/** icon/32 — diferenças */
export const DiferencasIcon = ({ className }: P) =>
  card(["M6.66667 2.5V17.5M13.3333 2.5V17.5M2.5 6.66667H6.66667M13.3333 13.3333H17.5"], className);

/** icon/33 — pino (CEPs com erro) */
export const PinoIcon = ({ className }: P) =>
  card(
    [
      "M12.5 8.33333C12.5 9.71405 11.3807 10.8333 10 10.8333C8.61929 10.8333 7.5 9.71405 7.5 8.33333C7.5 6.95262 8.61929 5.83333 10 5.83333C11.3807 5.83333 12.5 6.95262 12.5 8.33333Z",
      "M10 17.5C10 17.5 15.8333 12.5 15.8333 8.33333C15.8333 6.78624 15.2188 5.30251 14.1248 4.20854C13.0308 3.11458 11.5471 2.5 10 2.5C8.4529 2.5 6.96917 3.11458 5.87521 4.20854C4.78125 5.30251 4.16667 6.78624 4.16667 8.33333C4.16667 12.5 10 17.5 10 17.5Z",
    ],
    className,
  );

/** icon/34 — terminal (log técnico) */
export const TerminalIcon = ({ className }: P) => card(["M3.33333 14.1667L8.33333 9.16667L3.33333 4.16667M10 15.8333H16.6667"], className);

/** icon/35 — relógio (linha do tempo) */
export const RelogioIcon = ({ className }: P) =>
  card(
    [
      "M17.5 10C17.5 14.1421 14.1421 17.5 10 17.5C5.85786 17.5 2.5 14.1421 2.5 10C2.5 5.85786 5.85786 2.5 10 2.5C14.1421 2.5 17.5 5.85786 17.5 10Z",
      "M10 5.83333V10L12.5 11.6667",
    ],
    className,
  );

/** icon/37 — mapa (status por região) */
export const MapaIcon = ({ className }: P) =>
  card(["M7.5 3.33333L2.5 5V16.6667L7.5 15L12.5 16.6667L17.5 15V3.33333L12.5 5L7.5 3.33333Z", "M7.5 3.33333V15M12.5 5V16.6667"], className);

/** icon/38 — engrenagem/sol (gerenciar versão) */
export const GerenciarIcon = ({ className }: P) =>
  card(
    [
      "M12.5 10C12.5 11.3807 11.3807 12.5 10 12.5C8.61929 12.5 7.5 11.3807 7.5 10C7.5 8.61929 8.61929 7.5 10 7.5C11.3807 7.5 12.5 8.61929 12.5 10Z",
      "M10 1.66667V4.16667M10 15.8333V18.3333M3.5 3.5L5.25 5.25M14.75 14.75L16.5 16.5M1.66667 10H4.16667M15.8333 10H18.3333M3.5 16.5L5.25 14.75M14.75 5.25L16.5 3.5",
    ],
    className,
  );
