/**
 * Regras de status/percentual das áreas do Território. Puro (sem I/O): roda no
 * servidor e no client.
 *
 * Unidade de área = rua (CEP). Uma rua está liberada quando `ativa_efetiva`
 * (view vw_regra_efetiva_rua: rua, bairro, cidade e estado ativos).
 */

export type AreaStatus = "liberado" | "parcial" | "fechado";

/** Gênero do rótulo: "Liberado" (estado, bairro) × "Liberada" (cidade, zona, rua). */
export type Genero = "m" | "f";

export function statusFrom(ativo: boolean, liberadas: number, total: number): AreaStatus {
  if (!ativo || liberadas === 0) return "fechado";
  if (liberadas >= total) return "liberado";
  return "parcial";
}

export function pct(liberadas: number, total: number) {
  return total > 0 ? Math.round((liberadas / total) * 100) : 0;
}

export function statusLabel(status: AreaStatus, genero: Genero = "m") {
  if (status === "parcial") return "Parcial";
  const base = status === "liberado" ? "Liberad" : "Fechad";
  return base + (genero === "f" ? "a" : "o");
}

/** Cores do design system (01-design-system.md › Cores de status). */
export const STATUS_COLOR: Record<AreaStatus, string> = {
  liberado: "#005748",
  parcial: "#C1D82B",
  fechado: "#A8ADB0",
};

/** dia_semana ISO: 1 = segunda … 7 = domingo. */
export const DIAS = [
  { n: 1, curto: "Seg", nome: "segunda" },
  { n: 2, curto: "Ter", nome: "terça" },
  { n: 3, curto: "Qua", nome: "quarta" },
  { n: 4, curto: "Qui", nome: "quinta" },
  { n: 5, curto: "Sex", nome: "sexta" },
  { n: 6, curto: "Sáb", nome: "sábado" },
  { n: 7, curto: "Dom", nome: "domingo" },
] as const;

export function diaCurto(n: number) {
  return DIAS.find((d) => d.n === n)?.curto ?? "?";
}

export function diaNome(n: number) {
  return DIAS.find((d) => d.n === n)?.nome ?? "?";
}

const numberBR = new Intl.NumberFormat("pt-BR");
export const fmt = (n: number) => numberBR.format(n);

export function plural(n: number, um: string, varios: string) {
  return `${fmt(n)} ${n === 1 ? um : varios}`;
}

/** "Vila Madalena" → "vila-madalena" (para URLs). */
export function slugify(nome: string) {
  return nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Normaliza para busca: sem acento, minúsculo. */
export function searchKey(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function formatCep(cep: string) {
  const d = cep.replace(/\D/g, "");
  return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : cep;
}
