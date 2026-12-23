import { z } from "zod";

/*
 * Política de envio da VTEX → dia de entrega (sem I/O; testes em politicas.test.ts).
 *
 * Cada tabela_frete é uma política. O dia de entrega não vem do nome: é a janela
 * de envio (shippingHoursSettings) + o prazo da tabela de frete (TimeCost) em
 * dias úteis. Sábado e domingo só contam se a política entrega nesses dias
 * (weekendAndHolidays). Ex.: janela qui + 2 dias → seg; com sábado ligado → sáb.
 * Feriados empurram a entrega de uma semana específica, não o dia da política.
 *
 * Datas da VTEX: dayOfWeek 0 = domingo … 6 = sábado. No painel, ISO: 1 = segunda … 7 = domingo.
 */

const hora = z.string().regex(/^\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/);

/** Só os campos que o painel usa de GET /api/logistics/pvt/shipping-policies. */
export const politicaVtexSchema = z.object({
  id: z.string().min(1),
  name: z.string().nullish(),
  isActive: z.boolean(),
  additionalTime: z.string().nullish(),
  weekendAndHolidays: z
    .object({ saturday: z.boolean().nullish(), sunday: z.boolean().nullish(), holiday: z.boolean().nullish() })
    .nullish(),
  shippingHoursSettings: z
    .object({
      shippingHours: z
        .array(z.object({ dayOfWeek: z.number().int().min(0).max(6), openingTime: hora, closingTime: hora }))
        .nullish(),
    })
    .nullish(),
});
export type PoliticaVtex = z.infer<typeof politicaVtexSchema>;

const NOME_DIA = ["", "seg", "ter", "qua", "qui", "sex", "sáb", "dom"];

/** dayOfWeek da VTEX (0 = domingo) → ISO (7 = domingo). */
export const isoDoDiaVtex = (d: number) => (d === 0 ? 7 : d);

/** Dia (ISO) da entrega: `prazoDias` dias úteis depois do dia da janela de envio. */
export function diaDeEntrega(janelaDia: number, prazoDias: number, fimDeSemana: { sabado: boolean; domingo: boolean }): number {
  let dia = janelaDia;
  let faltam = Math.ceil(prazoDias);
  while (faltam > 0) {
    dia = (dia % 7) + 1;
    if (dia === 6 && !fimDeSemana.sabado) continue;
    if (dia === 7 && !fimDeSemana.domingo) continue;
    faltam -= 1;
  }
  return dia;
}

/** Linha de tabela_frete que a leitura atualiza. */
export type LinhaPolitica = { vtex_id: string; dia_semana: number; prazo_dias: number | string | null };

export type AtualizacaoPolitica = {
  nome?: string | null;
  ativa?: boolean;
  janela_dia?: number;
  janela_inicio?: string;
  janela_fim?: string;
  sabado?: boolean;
  entrega_feriado?: boolean;
  dia_semana?: number;
  aviso: string | null;
};

/**
 * O que gravar em tabela_frete a partir da política lida na VTEX (casada pelo ID
 * exato). Sem política: não mexe em nada além do aviso (uma leitura incompleta
 * não pode desligar entregas).
 */
export function aplicarPolitica(linha: LinhaPolitica, politica: PoliticaVtex | undefined): AtualizacaoPolitica {
  if (!politica) return { aviso: "Política não encontrada na VTEX; nada foi alterado." };

  const avisos: string[] = [];
  const sabado = politica.weekendAndHolidays?.saturday === true;
  const domingo = politica.weekendAndHolidays?.sunday === true;
  const out: AtualizacaoPolitica = { nome: politica.name ?? null, ativa: politica.isActive, sabado, entrega_feriado: politica.weekendAndHolidays?.holiday === true, aviso: null };

  const janelas = politica.shippingHoursSettings?.shippingHours ?? [];
  if (janelas.length === 1) {
    const j = janelas[0];
    out.janela_dia = isoDoDiaVtex(j.dayOfWeek);
    out.janela_inicio = j.openingTime;
    out.janela_fim = j.closingTime;
  } else if (janelas.length === 0) {
    avisos.push("Política sem janela de envio; dia mantido.");
  } else {
    const dias = janelas.map((j) => NOME_DIA[isoDoDiaVtex(j.dayOfWeek)]).join(", ");
    avisos.push(`Janela de envio em ${janelas.length} dias (${dias}); o painel espera um. Dia mantido.`);
  }

  const prazo = linha.prazo_dias == null ? null : Number(linha.prazo_dias);
  if (out.janela_dia != null) {
    if (prazo == null || !Number.isFinite(prazo)) avisos.push("Sem prazo da tabela de frete; dia mantido.");
    else out.dia_semana = diaDeEntrega(out.janela_dia, prazo, { sabado, domingo });
  }
  if (politica.additionalTime && !/^0?0:00:00(\.0+)?$/.test(politica.additionalTime)) {
    avisos.push(`Tempo adicional ${politica.additionalTime} na política não entra no cálculo do dia.`);
  }
  if (out.dia_semana != null && out.dia_semana !== linha.dia_semana) {
    avisos.push(`Dia de entrega mudou na VTEX: ${NOME_DIA[linha.dia_semana]} → ${NOME_DIA[out.dia_semana]}.`);
  }
  out.aviso = avisos.length ? avisos.join(" ") : null;
  return out;
}
