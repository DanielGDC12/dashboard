import { z } from "zod";

/*
 * Projeção de uma assinatura da VTEX (Subscriptions API v3) para o que o
 * painel guarda. É AQUI que se garante que nenhum dado pessoal entra no banco:
 *
 *  - o schema abaixo lista só os campos lidos; o zod descarta o resto
 *    (customerId, customerEmail, purchaseSettings, items, customData…);
 *  - `projetarAssinatura` devolve exatamente CAMPOS_GRAVADOS — o teste
 *    `projecao.test.ts` falha se aparecer qualquer outro campo;
 *  - o addressId só é usado em memória para buscar o CEP e não é gravado.
 *
 * Módulo puro (sem I/O) para rodar com `node --test`.
 */

// -----------------------------------------------------------------------------
// Entrada: campos lidos da VTEX (todo o resto é descartado)
// -----------------------------------------------------------------------------
const PERIODICIDADE = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"] as const;
export type Periodicidade = (typeof PERIODICIDADE)[number];

const STATUS_VTEX = ["ACTIVE", "PAUSED", "CANCELED", "EXPIRED", "MISSING"] as const;

export const assinaturaVtexSchema = z.object({
  id: z.string().min(1).max(64),
  status: z.enum(STATUS_VTEX),
  isSkipped: z.boolean().nullish(),
  nextPurchaseDate: z.string().nullish(),
  lastPurchaseDate: z.string().nullish(),
  plan: z
    .object({
      id: z.string().nullish(),
      frequency: z
        .object({
          periodicity: z.enum(PERIODICIDADE).nullish(),
          interval: z.number().int().positive().nullish(),
        })
        .nullish(),
      purchaseDay: z.string().nullish(),
    })
    .nullish(),
  shippingAddress: z
    .object({
      addressId: z.string().min(1),
      addressType: z.enum(["residential", "pickup"]).catch("residential"),
    })
    .nullish(),
});
export type AssinaturaVtex = z.infer<typeof assinaturaVtexSchema>;

// -----------------------------------------------------------------------------
// Saída: a linha de public.assinatura
// -----------------------------------------------------------------------------
export const CAMPOS_GRAVADOS = [
  "vtex_subscription_id",
  "status",
  "frequencia",
  "plano_id",
  "periodicidade",
  "intervalo",
  "dia_entrega",
  "proximo_ciclo",
  "ultimo_ciclo",
  "pula_proximo",
  "tipo_endereco",
  "cep",
  "rua_id",
] as const;

export type StatusAssinatura = "ATIVA" | "PAUSADA" | "CANCELADA" | "EXPIRADA" | "INCOMPLETA";
export type Frequencia = "SEMANAL" | "QUINZENAL" | "MENSAL" | "OUTRA";

export type AssinaturaLocal = {
  vtex_subscription_id: string;
  status: StatusAssinatura;
  frequencia: Frequencia;
  plano_id: string | null;
  periodicidade: Periodicidade | null;
  intervalo: number | null;
  dia_entrega: number | null;
  proximo_ciclo: string | null;
  ultimo_ciclo: string | null;
  pula_proximo: boolean;
  tipo_endereco: "residential" | "pickup";
  cep: string | null;
  rua_id: number | null;
};

const STATUS: Record<(typeof STATUS_VTEX)[number], StatusAssinatura> = {
  ACTIVE: "ATIVA",
  PAUSED: "PAUSADA",
  CANCELED: "CANCELADA",
  EXPIRED: "EXPIRADA",
  MISSING: "INCOMPLETA",
};

/** Rótulo do plano a partir de periodicidade + intervalo. */
export function rotuloFrequencia(periodicidade: Periodicidade | null | undefined, intervalo: number | null | undefined): Frequencia {
  const n = intervalo ?? 1;
  if (periodicidade === "WEEKLY") return n === 1 ? "SEMANAL" : n === 2 ? "QUINZENAL" : "OUTRA";
  if (periodicidade === "DAILY") return n === 7 ? "SEMANAL" : n === 14 ? "QUINZENAL" : "OUTRA";
  if (periodicidade === "MONTHLY") return n === 1 ? "MENSAL" : "OUTRA";
  return "OUTRA";
}

const DIAS_EN = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const DIAS_PT = ["segunda", "terca", "quarta", "quinta", "sexta", "sabado", "domingo"];

/** purchaseDay semanal ("Sunday", "monday", "Terça") → dia ISO (1 = seg … 7 = dom). */
export function diaDaSemana(purchaseDay: string | null | undefined): number | null {
  if (!purchaseDay) return null;
  const s = purchaseDay
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/-feira$/, "")
    .trim();
  const i = DIAS_EN.indexOf(s) >= 0 ? DIAS_EN.indexOf(s) : DIAS_PT.indexOf(s);
  return i >= 0 ? i + 1 : null;
}

/** Data/hora ISO da VTEX → YYYY-MM-DD no fuso de São Paulo. */
export function dataSP(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
}

/** Dia ISO de uma data YYYY-MM-DD. */
export function diaIsoDe(data: string | null): number | null {
  if (!data) return null;
  const d = new Date(`${data}T12:00:00Z`);
  return ((d.getUTCDay() + 6) % 7) + 1;
}

/** Só aceita CEP com 8 dígitos (CEP mascarado "2****-0**" vira null). */
export function normalizarCep(valor: string | null | undefined): string | null {
  if (!valor) return null;
  const s = valor.replace(/\D/g, "");
  return s.length === 8 ? s : null;
}

/**
 * Converte a assinatura (já validada) na linha gravada.
 * `cep` vem da busca do endereço; `ruaId` do nosso cadastro (CEP → rua).
 */
export function projetarAssinatura(a: AssinaturaVtex, cep: string | null, ruaId: number | null): AssinaturaLocal {
  const periodicidade = a.plan?.frequency?.periodicity ?? null;
  const intervalo = a.plan?.frequency?.interval ?? null;
  const proximo = dataSP(a.nextPurchaseDate);
  const tipoEndereco = a.shippingAddress?.addressType ?? "residential";
  const cepOk = tipoEndereco === "pickup" ? null : normalizarCep(cep);
  return {
    vtex_subscription_id: a.id,
    status: STATUS[a.status],
    frequencia: rotuloFrequencia(periodicidade, intervalo),
    plano_id: a.plan?.id ?? null,
    periodicidade,
    intervalo,
    // Semanal: o purchaseDay é o dia fixo. Demais: o dia do próximo ciclo.
    dia_entrega: (periodicidade === "WEEKLY" ? diaDaSemana(a.plan?.purchaseDay) : null) ?? diaIsoDe(proximo),
    proximo_ciclo: proximo,
    ultimo_ciclo: dataSP(a.lastPurchaseDate),
    pula_proximo: a.isSkipped ?? false,
    tipo_endereco: tipoEndereco,
    cep: cepOk,
    rua_id: cepOk ? ruaId : null,
  };
}
