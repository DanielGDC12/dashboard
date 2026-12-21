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
  "dia_compra",
  "proximo_ciclo",
  "ultimo_ciclo",
  "pula_proximo",
  "tipo_endereco",
  "cep",
  "rua_id",
] as const;

export type StatusAssinatura = "ATIVA" | "PAUSADA" | "CANCELADA" | "EXPIRADA" | "INCOMPLETA";
/**
 * Frequências aceitas na loja. Na VTEX são "7 day" … "35 day", que a API v3
 * devolve como { periodicity: "DAILY", interval: N }. Qualquer outra vira OUTRA.
 */
export const FREQUENCIAS_DIAS = [7, 14, 21, 28, 35] as const;
export type FrequenciaDias = (typeof FREQUENCIAS_DIAS)[number];
export type Frequencia = `${FrequenciaDias}_DIAS` | "OUTRA";

export const FREQUENCIA_LABEL: Record<Frequencia, string> = {
  "7_DIAS": "A cada 7 dias",
  "14_DIAS": "A cada 14 dias",
  "21_DIAS": "A cada 21 dias",
  "28_DIAS": "A cada 28 dias",
  "35_DIAS": "A cada 35 dias",
  OUTRA: "Outra frequência",
};

export type AssinaturaLocal = {
  vtex_subscription_id: string;
  status: StatusAssinatura;
  frequencia: Frequencia;
  plano_id: string | null;
  periodicidade: Periodicidade | null;
  intervalo: number | null;
  /** Dia em que a VTEX gera o pedido; o dia de entrega (dia_entrega) é calculado pelo banco. */
  dia_compra: number | null;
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

/** Período do plano em dias (DAILY N = N; WEEKLY N = 7N). Mensal/anual: null. */
export function diasDoPlano(periodicidade: Periodicidade | null | undefined, intervalo: number | null | undefined): number | null {
  const n = intervalo ?? 1;
  if (periodicidade === "DAILY") return n;
  if (periodicidade === "WEEKLY") return 7 * n;
  return null;
}

/** Rótulo do plano: uma das FREQUENCIAS_DIAS ou OUTRA. */
export function rotuloFrequencia(periodicidade: Periodicidade | null | undefined, intervalo: number | null | undefined): Frequencia {
  const dias = diasDoPlano(periodicidade, intervalo);
  const ok = FREQUENCIAS_DIAS.find((d) => d === dias);
  return ok ? `${ok}_DIAS` : "OUTRA";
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
    // Dia em que o pedido é gerado. Semanal: o purchaseDay. Demais: o dia do próximo ciclo.
    // O dia de entrega sai daqui no banco (trigger assinatura_dia_entrega, pelas janelas das políticas).
    dia_compra: (periodicidade === "WEEKLY" ? diaDaSemana(a.plan?.purchaseDay) : null) ?? diaIsoDe(proximo),
    proximo_ciclo: proximo,
    ultimo_ciclo: dataSP(a.lastPurchaseDate),
    pula_proximo: a.isSkipped ?? false,
    tipo_endereco: tipoEndereco,
    cep: cepOk,
    rua_id: cepOk ? ruaId : null,
  };
}
