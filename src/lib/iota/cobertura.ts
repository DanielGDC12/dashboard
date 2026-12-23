import { aplicarItens, estadoDaRua, type Base, type ItemRascunho, type Nivel } from "../rascunho/impacto.ts";

/*
 * Em quais ruas cada item da publicação mexe na VTEX, e com quais dias.
 *
 * Sai do estado FINAL de cada rua com a publicação inteira aplicada, e cada rua
 * fica com um item só. Assim, fechar a cidade fecha também o bairro que mudou de
 * dias na mesma publicação, e reabrir a cidade devolve a cada bairro os dias dele.
 *
 *  - Rua que termina fechada: o INATIVAR mais específico que a cobre. Sem ele, já
 *    estava fechada e ninguém mexe.
 *  - Rua que termina liberada: o item DIAS de onde vêm os dias dela; sem ele, o
 *    ATIVAR mais específico que a cobre.
 *
 * Puro (sem I/O): `node --test src/lib/iota/cobertura.test.ts`.
 */

export type ItemCobertura = ItemRascunho & { id: number };
export type GrupoCobertura = { dias: number[]; ruaIds: number[] };

const NIVEIS: Nivel[] = ["RUA", "BAIRRO", "CIDADE"]; // do mais específico ao mais geral

export function gruposPorItem(base: Base, itens: ItemCobertura[]): Map<number, GrupoCobertura[]> {
  const depois = aplicarItens(base, itens);
  const porArea = new Map(itens.map((i) => [`${i.acao}:${i.entidade_tipo}:${i.entidade_id}`, i.id]));
  const grupos = new Map<number, Map<string, GrupoCobertura>>();

  for (const rua of base.ruas.values()) {
    const fim = estadoDaRua(depois, rua.id);
    if (!fim) continue;
    const area: Record<Nivel, number> = { RUA: rua.id, BAIRRO: rua.bairro_id, CIDADE: base.bairros.get(rua.bairro_id)!.cidade_id };
    const achar = (acao: ItemCobertura["acao"], niveis: Nivel[]) => {
      for (const n of niveis) {
        const id = porArea.get(`${acao}:${n}:${area[n]}`);
        if (id !== undefined) return id;
      }
      return undefined;
    };

    let dono: number | undefined;
    if (!fim.ativa) dono = achar("INATIVAR", NIVEIS);
    else if (fim.origem) dono = achar("DIAS", NIVEIS.slice(0, NIVEIS.indexOf(fim.origem) + 1)) ?? achar("ATIVAR", NIVEIS);
    if (dono === undefined) continue;

    const dias = fim.ativa ? fim.dias : [];
    const doItem = grupos.get(dono) ?? new Map<string, GrupoCobertura>();
    grupos.set(dono, doItem);
    const grupo = doItem.get(dias.join()) ?? { dias, ruaIds: [] };
    doItem.set(dias.join(), grupo);
    grupo.ruaIds.push(rua.id);
  }
  return new Map([...grupos].map(([id, g]) => [id, [...g.values()]]));
}
