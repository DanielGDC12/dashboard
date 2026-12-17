/*
 * Situação de uma assinatura no território: cruza o CEP e o dia da assinatura
 * com as ruas do cadastro (vw_regra_efetiva_rua). Puro, para `node --test`.
 *
 * Unidade de área = rua. Um CEP pode ser de mais de uma rua (CEP geral da
 * cidade, por exemplo): se as ruas forem de bairros diferentes, ou discordarem
 * entre si, a situação é CEP_AMBIGUO.
 */

export type Situacao =
  | "LIBERADA"
  | "DIA_FORA"
  | "FECHADA"
  | "FORA_DO_CADASTRO"
  | "CEP_AMBIGUO"
  | "SEM_CEP"
  | "RETIRADA";

/** Ordem de exibição (do que está bem ao que pede atenção). */
export const SITUACOES: Situacao[] = ["LIBERADA", "DIA_FORA", "FECHADA", "FORA_DO_CADASTRO", "CEP_AMBIGUO", "SEM_CEP", "RETIRADA"];

export type RuaArea = {
  rua_id: number;
  bairro_id: number;
  cep: string;
  /** dias ISO (1 = seg … 7 = dom) da regra efetiva da rua */
  dias: number[] | null;
  /** rua, bairro, cidade e estado ativos */
  ativa_efetiva: boolean;
};

export type AssinaturaArea = {
  tipo_endereco: "residential" | "pickup";
  cep: string | null;
  dia_entrega: number | null;
};

export type ResultadoArea = {
  situacao: Situacao;
  /** rua resolvida (só quando o CEP é de uma rua) */
  ruaId: number | null;
  /** bairro resolvido (quando todas as ruas do CEP são do mesmo bairro) */
  bairroId: number | null;
};

function situacaoDaRua(r: RuaArea, dia: number | null): "LIBERADA" | "DIA_FORA" | "FECHADA" {
  if (!r.ativa_efetiva) return "FECHADA";
  const dias = r.dias ?? [];
  if (!dias.length) return "DIA_FORA";
  if (dia != null && !dias.includes(dia)) return "DIA_FORA";
  return "LIBERADA";
}

/** `ruas`: as ruas do cadastro com o CEP da assinatura (pode ser vazio). */
export function situacaoNaArea(a: AssinaturaArea, ruas: RuaArea[]): ResultadoArea {
  if (a.tipo_endereco === "pickup") return { situacao: "RETIRADA", ruaId: null, bairroId: null };
  if (!a.cep) return { situacao: "SEM_CEP", ruaId: null, bairroId: null };
  const doCep = ruas.filter((r) => r.cep === a.cep);
  if (!doCep.length) return { situacao: "FORA_DO_CADASTRO", ruaId: null, bairroId: null };

  const bairros = new Set(doCep.map((r) => r.bairro_id));
  if (bairros.size > 1) return { situacao: "CEP_AMBIGUO", ruaId: null, bairroId: null };
  const bairroId = doCep[0].bairro_id;

  const situacoes = new Set(doCep.map((r) => situacaoDaRua(r, a.dia_entrega)));
  if (situacoes.size > 1) return { situacao: "CEP_AMBIGUO", ruaId: null, bairroId };
  return {
    situacao: [...situacoes][0],
    ruaId: doCep.length === 1 ? doCep[0].rua_id : null,
    bairroId,
  };
}
