import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { BairroNode, CidadeNode, EstadoNode } from "@/lib/territorio/data";
import { divergenciaVtex, type Divergencia } from "@/lib/territorio/comparacao";
import type { AreaStatus } from "@/lib/territorio/status";
import type { DivergenciasVtex, RotuloMapa, RuaMapa } from "@/components/territorio/mapa-territorio";
import { pontoDoCep } from "./ceps";
import { REGIOES, type RegiaoId } from "./config";
import { centroBairro, limitesEm, municipioNoMapa, regiaoDoEstado, statusPorCep5, type LngLat, type Limites } from "./regioes";

/*
 * Monta as props do MapaTerritorio para cada nível do Território.
 * Devolve null quando a área está fora da base do mapa (hoje: Grande SP e
 * Rio + Niterói + São Gonçalo);
 * nesse caso a página usa o mapa ilustrativo.
 */

export type VisaoMapa = {
  regiao: RegiaoId;
  limites: Limites;
  statusCep5: Record<string, [number, number]>;
  rotulos: RotuloMapa[];
  semPosicao: number;
  nivel: string;
  /** ruas no mapa (nível Bairro: todas; acima: só as que divergem da VTEX) */
  ruas: RuaMapa[];
  /** Painel × VTEX nesta visão; null = não deu para comparar */
  divergencias: DivergenciasVtex | null;
};

const CHAVE_TOTAL: Record<Divergencia, keyof DivergenciasVtex> = { SEM_VTEX: "semVtex", COM_VTEX: "comVtex", DIAS: "dias" };

/**
 * Ruas do bairro cruzadas com a VTEX (dias do CEP nas políticas ativas da UF).
 * Divergência = dias diferentes dos da VTEX, liberada no painel e fora das tabelas
 * de frete, ou fechada no painel e com entrega na VTEX.
 */
function ruasDoBairroNoMapa(bairro: BairroNode) {
  const ruas: RuaMapa[] = [];
  const div: DivergenciasVtex = { semVtex: 0, comVtex: 0, dias: 0 };
  for (const r of bairro.ruas) {
    const divergencia = divergenciaVtex(r);
    if (divergencia) div[CHAVE_TOTAL[divergencia]]++;
    const ponto = r.ponto ?? pontoDoCep(r.cep);
    if (!ponto) continue;
    ruas.push({ id: r.id, nome: r.logradouro, cep: r.cep, liberada: r.liberada, dias: r.dias, vtexDias: r.vtexDias, divergencia, ponto, href: `#rua-${r.id}` });
  }
  return { ruas, divergencias: div };
}

/** RPC territorio_divergencias_dias: totais de todas as ruas; `ruas` vem cortada no limite. */
type DivergenciasJson = { sem_vtex: number; com_vtex: number; dias: number; ruas: DivergenciaRow[] };

type DivergenciaRow = {
  rua_id: number;
  bairro_id: number;
  logradouro: string;
  cep: string;
  liberada: boolean;
  dias: number[];
  vtex_dias: number[];
  divergencia: Divergencia;
  latitude: number | string | null;
  longitude: number | string | null;
};

/** Status por CEP-5 e divergências Painel × VTEX das cidades (RPC no banco). */
async function cruzamentoCidades(cidades: CidadeNode[]) {
  const ids = cidades.map((c) => c.id);
  const hrefBairro = new Map(cidades.flatMap((c) => c.bairros.map((b) => [b.id, b.href] as const)));
  const supabase = await createClient();
  const [cep5, divs] = await Promise.all([
    supabase.rpc("territorio_cep5", { p_cidade_ids: ids }).range(0, 9999),
    supabase.rpc("territorio_divergencias_dias", { p_cidade_ids: ids }),
  ]);
  if (cep5.error) throw new Error(`[mapa] territorio_cep5: ${cep5.error.message}`);
  // A comparação é um complemento do mapa: se falhar, o Território continua abrindo.
  if (divs.error) console.error("[mapa] territorio_divergencias_dias", divs.error.message);
  const div = divs.error ? null : (divs.data as DivergenciasJson);

  const statusCep5: Record<string, [number, number]> = {};
  for (const r of (cep5.data ?? []) as { cep5: string; liberadas: number; total: number }[]) statusCep5[r.cep5] = [r.liberadas, r.total];

  const ruas: RuaMapa[] = [];
  const divergencias: DivergenciasVtex | null = div && { semVtex: div.sem_vtex, comVtex: div.com_vtex, dias: div.dias };
  for (const r of div?.ruas ?? []) {
    const ponto: LngLat | null = r.latitude != null && r.longitude != null ? [Number(r.longitude), Number(r.latitude)] : pontoDoCep(r.cep);
    if (!ponto) continue;
    const href = hrefBairro.get(r.bairro_id);
    ruas.push({ id: r.rua_id, nome: r.logradouro, cep: r.cep, liberada: r.liberada, dias: r.dias, vtexDias: r.vtex_dias, divergencia: r.divergencia, ponto, href: href ? `${href}#rua-${r.rua_id}` : "#" });
  }
  return { statusCep5, ruas, divergencias };
}

function valor(status: AreaStatus, pct: number) {
  return status === "fechado" ? "fechado" : `${pct}%`;
}

/** Enquadra os pontos (com folga); com menos de 2 pontos usa o padrão. */
function limitesDosPontos(pontos: [number, number][], padrao: Limites, folga = 0.02): Limites {
  if (pontos.length < 2) return padrao;
  const xs = pontos.map((p) => p[0]);
  const ys = pontos.map((p) => p[1]);
  return [
    [Math.min(...xs) - folga, Math.min(...ys) - folga],
    [Math.max(...xs) + folga, Math.max(...ys) + folga],
  ];
}

export async function visaoEstado(estado: EstadoNode): Promise<VisaoMapa | null> {
  const regiao = regiaoDoEstado(estado.sigla);
  if (!regiao) return null;
  const rotulos: RotuloMapa[] = [];
  let semPosicao = 0;
  for (const c of estado.cidades) {
    const m = municipioNoMapa(c.slug, c.ibge);
    if (!m) {
      semPosicao++;
      continue;
    }
    rotulos.push({ chave: c.slug, nome: c.nome, status: c.status, valor: valor(c.status, c.pct), href: c.href, posicao: m.centro });
  }
  return {
    regiao,
    limites: REGIOES[regiao].limitesEstado,
    rotulos,
    semPosicao,
    nivel: "cidades",
    ...(await cruzamentoCidades(estado.cidades)),
  };
}

export async function visaoCidade(cidade: CidadeNode): Promise<VisaoMapa | null> {
  const m = municipioNoMapa(cidade.slug, cidade.ibge);
  const regiao = regiaoDoEstado(cidade.uf);
  if (!m || !regiao) return null;
  const rotulos: RotuloMapa[] = [];
  let semPosicao = 0;
  for (const b of cidade.bairros) {
    const p = centroBairro(m.nome, b.nome);
    if (!p) {
      semPosicao++;
      continue;
    }
    rotulos.push({ chave: b.slug, nome: b.nome, status: b.status, valor: valor(b.status, b.pct), href: b.href, posicao: p });
  }
  return {
    regiao,
    // enquadra os bairros cadastrados; sem bairros com posição, o município inteiro
    limites: limitesDosPontos(rotulos.map((r) => r.posicao), m.limites),
    rotulos,
    semPosicao,
    nivel: "bairros",
    ...(await cruzamentoCidades([cidade])),
  };
}

export function visaoBairro(cidade: CidadeNode, bairro: BairroNode): VisaoMapa | null {
  const m = municipioNoMapa(cidade.slug, cidade.ibge);
  const regiao = regiaoDoEstado(cidade.uf);
  if (!m || !regiao) return null;
  const p = centroBairro(m.nome, bairro.nome);
  const cruzamento = ruasDoBairroNoMapa(bairro);
  const pontos = cruzamento.ruas.map((r) => r.ponto);
  const padrao = p ? limitesEm(p, 0.018) : m.limites;
  return {
    regiao,
    // enquadra as ruas do bairro; sem posição, ~2 km em volta do centro do bairro
    limites: limitesDosPontos(pontos, padrao, 0.006),
    statusCep5: statusPorCep5(bairro.ruas),
    rotulos: p
      ? [{ chave: bairro.slug, nome: bairro.nome, status: bairro.status, valor: valor(bairro.status, bairro.pct), href: bairro.href, posicao: p }]
      : [],
    semPosicao: p ? 0 : 1,
    nivel: "bairro",
    ...cruzamento,
  };
}
