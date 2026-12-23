/*
 * Publicado × desejado → itens do rascunho. Puro (sem I/O), para teste
 * (`node --test src/lib/rascunho/itens.test.ts`). A leitura e a gravação ficam em data.ts.
 */
import {
  aplicarItens,
  estadoDaRua,
  mesmosDias,
  normalizarDias,
  type Acao,
  type Base,
  type ItemRascunho,
  type Nivel,
  type StatusArea,
  type ValorItem,
} from "./impacto.ts";

export type ItemDb = {
  id: number;
  entidade_tipo: Nivel;
  entidade_id: number;
  acao: Acao;
  valor_anterior: ValorItem;
  valor_novo: ValorItem;
};
export type ItemNovo = Omit<ItemDb, "id">;

/** Estado desejado de uma área (absoluto, não delta). */
export type Desejo =
  | { tipo: "CIDADE"; id: number; status: StatusArea; dias: number[] }
  | { tipo: "BAIRRO"; id: number; status: StatusArea; segueCidade: boolean; dias: number[] }
  | { tipo: "RUA"; id: number; status: StatusArea; segueBairro: boolean; dias: number[] };

/** Valor publicado de uma área: status, dias efetivos (com herança) e se segue a área-mãe. */
export function publicado(base: Base, tipo: Nivel, id: number) {
  if (tipo === "CIDADE") {
    const c = base.cidades.get(id);
    return c ? { status: c.status, dias: base.dias.CIDADE.get(id) ?? [], segue: false } : null;
  }
  if (tipo === "BAIRRO") {
    const b = base.bairros.get(id);
    if (!b) return null;
    const proprios = base.dias.BAIRRO.get(id);
    return { status: b.status, dias: proprios ?? base.dias.CIDADE.get(b.cidade_id) ?? [], segue: !proprios };
  }
  const r = base.ruas.get(id);
  const e = estadoDaRua(base, id);
  return r && e ? { status: r.status, dias: e.dias, segue: r.segue_regra_bairro } : null;
}

/**
 * Itens líquidos (0 a 2) de uma área para chegar ao estado desejado a partir do
 * publicado. `diasHerdados` = dias que a área passa a herdar ao voltar a seguir a
 * área-mãe (rua › bairro, bairro › cidade), só informativo no payload.
 */
export function itensDaArea(base: Base, d: Desejo, diasHerdados: number[] = []): ItemNovo[] {
  const pub = publicado(base, d.tipo, d.id);
  if (!pub) throw new Error(`Área ${d.tipo} ${d.id} não encontrada.`);
  const area = { entidade_tipo: d.tipo, entidade_id: d.id };
  const out: ItemNovo[] = [];
  if (d.status !== pub.status)
    out.push({
      ...area,
      acao: d.status === "ATIVO" ? "ATIVAR" : "INATIVAR",
      valor_anterior: { status: pub.status },
      valor_novo: { status: d.status },
    });

  const segue = d.tipo === "RUA" ? d.segueBairro : d.tipo === "BAIRRO" ? d.segueCidade : false;
  const dias = normalizarDias(segue ? diasHerdados : d.dias);
  // Seguindo a área-mãe, os dias mudam com ela: não há item na própria área.
  if (segue ? pub.segue : !pub.segue && mesmosDias(dias, pub.dias)) return out;
  const valor = (v: number[], s: boolean): ValorItem =>
    d.tipo === "RUA" ? { dias: v, segue_regra_bairro: s } : d.tipo === "BAIRRO" ? { dias: v, segue_regra_cidade: s } : { dias: v };
  out.push({ ...area, acao: "DIAS", valor_anterior: valor(pub.dias, pub.segue), valor_novo: valor(dias, segue) });
  return out;
}

/** Itens do rascunho depois de aplicar os desejos (substitui os das áreas editadas). */
export function mesclar(base: Base, atuais: ItemRascunho[], desejos: Desejo[]) {
  const editadas = new Set(desejos.map((d) => `${d.tipo}:${d.id}`));
  const mantidos = atuais.filter((i) => !editadas.has(`${i.entidade_tipo}:${i.entidade_id}`));
  const doNivel = (tipo: Nivel) => desejos.filter((d) => d.tipo === tipo);

  // De cima para baixo: quem volta a seguir herda os dias já editados da área-mãe.
  const cidades = doNivel("CIDADE").flatMap((d) => itensDaArea(base, d));
  const comCidades = aplicarItens(base, [...mantidos, ...cidades]);
  const bairros = doNivel("BAIRRO").flatMap((d) => {
    const cidadeId = base.bairros.get(d.id)?.cidade_id;
    return itensDaArea(base, d, (cidadeId && comCidades.dias.CIDADE.get(cidadeId)) || []);
  });
  const comBairros = aplicarItens(comCidades, bairros);
  const ruas = doNivel("RUA").flatMap((d) => {
    const bairroId = base.ruas.get(d.id)?.bairro_id;
    return itensDaArea(base, d, (bairroId && publicado(comBairros, "BAIRRO", bairroId)?.dias) || []);
  });
  return { mantidos, novos: [...cidades, ...bairros, ...ruas] };
}
