import { z } from "zod";

/*
 * Contrato da API do Iota.Hub (API Provider "mantiqueira").
 * Fonte: https://beta.hub.iotaapp.com.br/app/api-docs (lido em 04/12/2026).
 *
 * A doc publica só NOMES e TIPOS dos campos — sem exemplos nem valores
 * permitidos. Tudo marcado com `A CONFIRMAR` é uma escolha nossa que precisa
 * ser validada com o Iota.Hub (ver docs/integracao-iota.md).
 */

// -----------------------------------------------------------------------------
// Valores combinados (A CONFIRMAR com o Iota.Hub)
// -----------------------------------------------------------------------------
export const SCHEMA_VERSION = "1.0"; // A CONFIRMAR

export const TIPO_EVENTO = {
  frete: "PUBLICACAO_FRETE", // A CONFIRMAR
} as const;

/** Ação no contrato. O DER usa ATIVAR | INATIVAR | DIAS. */
export const ACAO_IOTA = ["ATIVAR", "DESATIVAR", "DEFINIR_DIAS"] as const;
export type AcaoIota = (typeof ACAO_IOTA)[number];

export const AMBIENTE = ["PRODUCAO", "HLG"] as const; // A CONFIRMAR
export const MODO = ["REAL", "SIMULACAO"] as const; // A CONFIRMAR

/** dias_entrega é string[] no contrato. ISO 1 = segunda … 7 = domingo. */
export const DIA_IOTA = ["SEG", "TER", "QUA", "QUI", "SEX", "SAB", "DOM"] as const; // A CONFIRMAR

// -----------------------------------------------------------------------------
// POST /freight — Atualiza/Cria registros de frete
// -----------------------------------------------------------------------------
const diasEntrega = z.array(z.string());

const estadoArea = z.object({
  status: z.string(), // ATIVO | INATIVO
  dias_entrega: diasEntrega,
});

export const alteracaoFreteSchema = z.object({
  seq: z.number().int(),
  item_id: z.string(),
  acao: z.enum(ACAO_IOTA),
  alvo: z.object({
    nivel: z.string(), // CIDADE | BAIRRO | RUA
    id: z.number(),
    nome: z.string(),
    hierarquia: z.object({
      uf: z.string(),
      cidade: z.string(),
      cidade_ibge: z.string(),
      zona: z.string().nullable(),
    }),
  }),
  antes: estadoArea,
  depois: estadoArea,
  propagacao: z.string(), // A CONFIRMAR — ver PROPAGACAO em payload-frete.ts
  cobertura: z.object({
    faixas_cep: z.array(z.object({ inicio: z.string(), fim: z.string() })),
    excecoes: z.array(
      z.object({
        nivel: z.string(),
        id: z.number(),
        cep: z.string(),
        motivo: z.string(),
      }),
    ),
  }),
});
export type AlteracaoFrete = z.infer<typeof alteracaoFreteSchema>;

export const freteRequestSchema = z.object({
  schema_version: z.string(),
  tipo_evento: z.string(),
  publicacao: z.object({
    id: z.string(),
    chave_idempotencia: z.string(),
    tipo: z.string(), // NORMAL | REPROCESSO | CORRECAO
    // A doc tipa como "object" (provavelmente null no exemplo deles)
    publicacao_origem_id: z.string().nullable(),
    ambiente: z.enum(AMBIENTE),
    modo: z.enum(MODO),
    publicado_por: z.object({
      // A CONFIRMAR: a doc diz number; nossos usuários têm id uuid (allowed_users)
      usuario_id: z.union([z.number(), z.string()]),
      email: z.string(),
    }),
    publicado_em: z.string(),
    vigencia: z.object({
      aplicar_a_partir_de: z.string(), // YYYY-MM-DD
      politica_assinaturas_ativas: z.string(), // A CONFIRMAR
    }),
    callback_url: z.string().nullable(),
    observacao: z.string(),
  }),
  resumo: z.object({
    total_alteracoes: z.number().int(),
    por_acao: z.object({
      DEFINIR_DIAS: z.number().int(),
      DESATIVAR: z.number().int(),
      ATIVAR: z.number().int(),
    }),
    impacto: z.object({
      analise_id: z.string().nullable(),
      qtd_assinaturas_afetadas: z.number().int(),
      qtd_pulam_entrega: z.number().int(),
      qtd_entrega_duplicada: z.number().int(),
      qtd_muda_dia: z.number().int(),
    }),
  }),
  alteracoes: z.array(alteracaoFreteSchema),
});
export type FreteRequest = z.infer<typeof freteRequestSchema>;

// -----------------------------------------------------------------------------
// Respostas
// 200 e 500: { message: string }
// 401: { statusCode, message, extraMessage, errorCode } (ex.: 1005 token inválido)
// -----------------------------------------------------------------------------
export const respostaIotaSchema = z
  .object({
    message: z.string().optional(),
    statusCode: z.number().optional(),
    extraMessage: z.string().optional(),
    errorCode: z.number().optional(),
  })
  .loose();
export type RespostaIota = z.infer<typeof respostaIotaSchema>;
