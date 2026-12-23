/*
 * Contrato v2 (21/12/2026): cada alteração diz à IOTA exatamente o que fazer nas
 * tabelas de frete da VTEX, sem que ela precise interpretar área, hierarquia ou dias.
 *
 *   aplicacao_vtex = { faixas_cep, incluir_em: [política], remover_de: [política] }
 *
 * É um ESTADO FINAL, e não uma diferença: as faixas ficam nas políticas dos dias
 * de `depois` e saem de todas as outras políticas ativas da mesma UF. Assim, reenviar
 * o mesmo item não muda nada, e uma divergência antiga na VTEX é corrigida.
 *  - DEFINIR_DIAS / ATIVAR: incluir nos dias de `depois`, remover dos outros dias da UF.
 *  - DESATIVAR: remover de todas as políticas da UF.
 *
 * As faixas já vêm sem os CEPs de `cobertura.excecoes` (regra própria, rua inativa).
 * Puro (sem I/O), para teste com `node --test`.
 */

const SIGLA = ["SEG", "TER", "QUA", "QUI", "SEX", "SAB", "DOM"] as const;
type Sigla = (typeof SIGLA)[number];

/** Tipo de evento da alteração (contrato v2, 23/12/2026). */
export function eventoDe(acao: "ATIVAR" | "DESATIVAR" | "DEFINIR_DIAS", desativa: boolean): "CREATE" | "UPDATE" | "DELETE" {
  if (desativa || acao === "DESATIVAR") return "DELETE";
  return acao === "ATIVAR" ? "CREATE" : "UPDATE";
}

export type PoliticaEnvio = { vtex_id: string; uf: string; dia_semana: number };
export type RefPolitica = { vtex_id: string; dia: Sigla };
export type AplicacaoVtex = {
  faixas_cep: { inicio: string; fim: string }[];
  incluir_em: RefPolitica[];
  remover_de: RefPolitica[];
};

const sigla = (d: number): Sigla => SIGLA[d - 1];

export function aplicacaoVtex(opts: {
  acao: "ATIVAR" | "DESATIVAR" | "DEFINIR_DIAS";
  uf: string;
  /** Dias ISO 1..7 depois da alteração. */
  diasDepois: number[];
  /** Políticas ATIVAS (tabela_frete). */
  politicas: PoliticaEnvio[];
  faixas: { inicio: string; fim: string }[];
}): AplicacaoVtex {
  const { acao, uf, politicas, faixas } = opts;
  const daUf = politicas.filter((p) => p.uf === uf).sort((a, b) => a.dia_semana - b.dia_semana);
  if (!daUf.length) throw new Error(`Nenhuma política de envio ativa para a UF "${uf}".`);

  const dias = acao === "DESATIVAR" ? [] : [...new Set(opts.diasDepois)];
  for (const d of dias)
    if (!daUf.some((p) => p.dia_semana === d))
      throw new Error(`Não há política de envio ativa para ${sigla(d) ?? d} em ${uf}.`);

  const ref = (p: PoliticaEnvio): RefPolitica => ({ vtex_id: p.vtex_id, dia: sigla(p.dia_semana) });
  return {
    faixas_cep: faixas,
    incluir_em: daUf.filter((p) => dias.includes(p.dia_semana)).map(ref),
    remover_de: daUf.filter((p) => !dias.includes(p.dia_semana)).map(ref),
  };
}

/**
 * Testes em produção (sem HLG): manda tudo para a política inativa de teste
 * (env IOTA_POLITICA_TESTE, ex. "16d9986"). Item que inclui vira "incluir na de
 * teste"; item que só remove (DESATIVAR) vira "remover da de teste".
 */
export function paraPoliticaDeTeste(ap: AplicacaoVtex, vtexIdTeste: string): AplicacaoVtex {
  const inclui = ap.incluir_em[0];
  const ref = { vtex_id: vtexIdTeste, dia: (inclui ?? ap.remover_de[0])?.dia ?? "SEG" };
  return { faixas_cep: ap.faixas_cep, incluir_em: inclui ? [ref] : [], remover_de: inclui ? [] : [ref] };
}
