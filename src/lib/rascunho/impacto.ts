/*
 * Rascunho de território: estado das ruas antes/depois das alterações pendentes
 * e impacto em cada assinatura. Puro (sem I/O), para rodar no servidor e em
 * teste (`node --test src/lib/rascunho/impacto.test.ts`).
 *
 * Regras (as mesmas da view vw_regra_efetiva_rua):
 *  - Rua liberada = estado, cidade, bairro e rua ATIVO (sem cascata de status).
 *  - Dias = regra própria da rua (se não segue o bairro) › regra do bairro › regra da cidade.
 *
 * Impacto numa assinatura ATIVA, comparando a rua antes × depois:
 *  - rua deixa de ser liberada (ou fica sem dias)  → PULA (perde a entrega)
 *  - dia da assinatura sai dos dias da rua         → vai para o próximo dia novo:
 *      · na semana de referência (a da vigência), se o dia antigo já passou e o
 *        novo ainda vem → DUPLICA (duas entregas na mesma semana)
 *      · se o dia antigo ainda vinha e o novo já passou → PULA (fica sem entrega na semana)
 *      · senão → MUDA_DIA
 */

export type Nivel = "CIDADE" | "BAIRRO" | "RUA";
export type Acao = "ATIVAR" | "INATIVAR" | "DIAS";
export type StatusArea = "ATIVO" | "INATIVO";
export type TipoImpacto = "PULA" | "DUPLICA" | "MUDA_DIA";

export type ValorItem = { status?: StatusArea; dias?: number[]; segue_regra_bairro?: boolean } | null;

export type ItemRascunho = {
  entidade_tipo: Nivel;
  entidade_id: number;
  acao: Acao;
  valor_novo: ValorItem;
};

export type RuaBase = {
  id: number;
  bairro_id: number;
  status: StatusArea;
  segue_regra_bairro: boolean;
};

/** Cadastro publicado (o que vale hoje) da parte do território tocada pelo rascunho. */
export type Base = {
  estadoAtivo: Map<number, boolean>; // cidade_id → estado ATIVO?
  cidades: Map<number, { status: StatusArea }>;
  bairros: Map<number, { cidade_id: number; status: StatusArea }>;
  ruas: Map<number, RuaBase>;
  dias: { CIDADE: Map<number, number[]>; BAIRRO: Map<number, number[]>; RUA: Map<number, number[]> };
};

export type EstadoRua = { ativa: boolean; dias: number[]; origem: Nivel | null };

/** Aplica os itens do rascunho sobre a base (cópia; a base não muda). */
export function aplicarItens(base: Base, itens: ItemRascunho[]): Base {
  const out: Base = {
    estadoAtivo: base.estadoAtivo,
    cidades: new Map([...base.cidades].map(([k, v]) => [k, { ...v }])),
    bairros: new Map([...base.bairros].map(([k, v]) => [k, { ...v }])),
    ruas: new Map([...base.ruas].map(([k, v]) => [k, { ...v }])),
    dias: {
      CIDADE: new Map(base.dias.CIDADE),
      BAIRRO: new Map(base.dias.BAIRRO),
      RUA: new Map(base.dias.RUA),
    },
  };
  const alvo = (i: ItemRascunho) =>
    i.entidade_tipo === "CIDADE"
      ? out.cidades.get(i.entidade_id)
      : i.entidade_tipo === "BAIRRO"
        ? out.bairros.get(i.entidade_id)
        : out.ruas.get(i.entidade_id);

  for (const i of itens) {
    if (i.acao === "ATIVAR" || i.acao === "INATIVAR") {
      const a = alvo(i);
      if (a) a.status = i.acao === "ATIVAR" ? "ATIVO" : "INATIVO";
      continue;
    }
    const dias = normalizarDias(i.valor_novo?.dias);
    if (i.entidade_tipo === "RUA") {
      const rua = out.ruas.get(i.entidade_id);
      if (!rua) continue;
      if (i.valor_novo?.segue_regra_bairro) {
        rua.segue_regra_bairro = true;
        out.dias.RUA.delete(rua.id);
      } else {
        rua.segue_regra_bairro = false;
        out.dias.RUA.set(rua.id, dias);
      }
    } else {
      out.dias[i.entidade_tipo].set(i.entidade_id, dias);
    }
  }
  return out;
}

export function estadoDaRua(base: Base, ruaId: number): EstadoRua | null {
  const rua = base.ruas.get(ruaId);
  const bairro = rua ? base.bairros.get(rua.bairro_id) : undefined;
  const cidade = bairro ? base.cidades.get(bairro.cidade_id) : undefined;
  if (!rua || !bairro || !cidade) return null;
  const ativa =
    rua.status === "ATIVO" &&
    bairro.status === "ATIVO" &&
    cidade.status === "ATIVO" &&
    (base.estadoAtivo.get(bairro.cidade_id) ?? false);
  const propria = !rua.segue_regra_bairro ? base.dias.RUA.get(rua.id) : undefined;
  if (propria) return { ativa, dias: propria, origem: "RUA" };
  const doBairro = base.dias.BAIRRO.get(rua.bairro_id);
  if (doBairro) return { ativa, dias: doBairro, origem: "BAIRRO" };
  const daCidade = base.dias.CIDADE.get(bairro.cidade_id);
  if (daCidade) return { ativa, dias: daCidade, origem: "CIDADE" };
  return { ativa, dias: [], origem: null };
}

export type AssinaturaBase = { id: number; rua_id: number; dia_entrega: number | null };

export type Impacto = {
  assinatura_id: number;
  rua_id: number;
  tipo: TipoImpacto;
  dia_anterior: number | null;
  dia_novo: number | null;
};

/**
 * Impacto do rascunho nas assinaturas ATIVAS informadas.
 * `diaReferencia` = dia ISO (1..7) em que a mudança passa a valer (vigência).
 */
export function calcularImpacto(
  base: Base,
  itens: ItemRascunho[],
  assinaturas: AssinaturaBase[],
  diaReferencia: number,
): Impacto[] {
  const depois = aplicarItens(base, itens);
  const cacheAntes = new Map<number, EstadoRua | null>();
  const cacheDepois = new Map<number, EstadoRua | null>();
  const get = (m: Map<number, EstadoRua | null>, b: Base, id: number) => {
    if (!m.has(id)) m.set(id, estadoDaRua(b, id));
    return m.get(id)!;
  };

  const out: Impacto[] = [];
  for (const a of assinaturas) {
    const antes = get(cacheAntes, base, a.rua_id);
    const novo = get(cacheDepois, depois, a.rua_id);
    if (!antes || !novo || !antes.ativa) continue; // quem já não recebia não é impactado
    const dia = a.dia_entrega;
    if (!novo.ativa || novo.dias.length === 0) {
      out.push({ assinatura_id: a.id, rua_id: a.rua_id, tipo: "PULA", dia_anterior: dia, dia_novo: null });
      continue;
    }
    if (!dia || novo.dias.includes(dia)) continue;
    const diaNovo = proximoDia(dia, novo.dias)!;
    out.push({ assinatura_id: a.id, rua_id: a.rua_id, tipo: tipoMudanca(dia, diaNovo, diaReferencia), dia_anterior: dia, dia_novo: diaNovo });
  }
  return out;
}

/** Na semana em que a mudança passa a valer (a partir de `ref`, ISO 1..7). */
export function tipoMudanca(diaAntigo: number, diaNovo: number, ref: number): TipoImpacto {
  const antigoJaPassou = diaAntigo < ref;
  const novoAindaVem = diaNovo >= ref;
  if (antigoJaPassou && novoAindaVem) return "DUPLICA";
  if (!antigoJaPassou && !novoAindaVem) return "PULA";
  return "MUDA_DIA";
}

/** Próximo dia (depois de `dia`, em ciclo) que está em `dias`. */
export function proximoDia(dia: number, dias: number[]): number | null {
  for (let k = 1; k <= 7; k++) {
    const cand = ((dia - 1 + k) % 7) + 1;
    if (dias.includes(cand)) return cand;
  }
  return null;
}

export function normalizarDias(dias: number[] | null | undefined): number[] {
  return [...new Set((dias ?? []).filter((d) => Number.isInteger(d) && d >= 1 && d <= 7))].sort((a, b) => a - b);
}

export function mesmosDias(a: number[] | null | undefined, b: number[] | null | undefined) {
  const x = normalizarDias(a);
  const y = normalizarDias(b);
  return x.length === y.length && x.every((d, i) => d === y[i]);
}

/** 1 = segunda … 7 = domingo, de uma data YYYY-MM-DD. */
export function diaIsoDe(data: string) {
  const dow = new Date(`${data}T12:00:00Z`).getUTCDay();
  return dow === 0 ? 7 : dow;
}

export function resumoImpacto(impactos: Impacto[]) {
  const r: Record<TipoImpacto, number> = { PULA: 0, DUPLICA: 0, MUDA_DIA: 0 };
  for (const i of impactos) r[i.tipo] += 1;
  return { total: impactos.length, ...r };
}
