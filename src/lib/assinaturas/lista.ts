import "server-only";
import { requireUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { faixaDoCep, municipioDoCep } from "@/lib/mapa/ceps";
import { slugify } from "@/lib/territorio/status";
import type { Situacao } from "./area";
import type { Filtros, FiltroStatus } from "./filtros";
import type { Frequencia } from "./projecao";
import { estaParada, type ResumoSincronizacao } from "./sincronizar";

/*
 * Aba Assinaturas: lê a cópia diária (public.assinatura, via vw_assinatura_area,
 * que calcula a situação na área com a regra de area.ts). Os filtros se somam (E)
 * e rodam no banco, sobre todas as ativas/pausadas copiadas.
 *
 * LGPD: a cópia só tem ID da assinatura, plano, dia, datas, tipo de endereço e
 * CEP (projecao.ts). Sessão do usuário: RLS só deixa ler.
 */

export const POR_PAGINA = 50;

export type Regiao =
  | { tipo: "BAIRRO"; bairro: string; cidade: string; uf: string; href: string }
  | { tipo: "FAIXA"; inicio: string; fim: string; municipio: string | null }
  | { tipo: "MUNICIPIO"; municipio: string }
  | null;

export type LinhaAssinatura = {
  /** ID da assinatura na VTEX (para o Atendimento achar no admin) */
  id: string;
  frequencia: Frequencia;
  diaEntrega: number | null;
  proximoCiclo: string | null;
  pulaProximo: boolean;
  retirada: boolean;
  cep: string | null;
  regiao: Regiao;
  situacao: Situacao;
};

export type Copia = {
  status: "OK" | "FALHA" | "EM_ANDAMENTO";
  /** em andamento, mas sem gravar nada há mais de 10 min: a etapa foi cortada */
  parada: boolean;
  iniciadaEm: string;
  finalizadaEm: string | null;
  erro: string | null;
  /** ativas + pausadas informadas pela VTEX (x-total-count) */
  totalVtex: number | null;
};

export type ListaAssinaturas = {
  linhas: LinhaAssinatura[];
  pagina: number;
  totalPaginas: number;
  /** total com os filtros de plano, CEP e situação, por status */
  totais: Record<FiltroStatus, number>;
  /** sincronização mais recente (pode estar em andamento ou ter falhado) */
  ultima: Copia | null;
  /** última sincronização que terminou bem: a cópia que está na tela */
  ultimaOk: Copia | null;
};

type Linha = {
  vtex_subscription_id: string;
  frequencia: Frequencia;
  dia_entrega: number | null;
  proximo_ciclo: string | null;
  pula_proximo: boolean;
  tipo_endereco: "residential" | "pickup";
  cep: string | null;
  situacao: Situacao;
  rua_id: number | null;
  bairro_id: number | null;
};

const COLUNAS = "vtex_subscription_id, frequencia, dia_entrega, proximo_ciclo, pula_proximo, tipo_endereco, cep, situacao, rua_id, bairro_id";

export async function listarAssinaturas(f: Filtros): Promise<ListaAssinaturas> {
  await requireUser();
  const supabase = await createClient();

  // Os quatro filtros juntos (E). `head`: só a contagem.
  const consulta = (status: FiltroStatus, head: boolean) => {
    let q = supabase.from("vw_assinatura_area").select(COLUNAS, { count: "exact", head }).eq("status", status);
    if (f.plano) q = q.eq("frequencia", f.plano);
    if (f.cepDe) q = q.gte("cep", f.cepDe);
    if (f.cepAte) q = q.lte("cep", f.cepAte);
    if (f.situacao) q = q.eq("situacao", f.situacao);
    return q;
  };

  const outro: FiltroStatus = f.status === "ATIVA" ? "PAUSADA" : "ATIVA";
  const de = (f.pagina - 1) * POR_PAGINA;
  const [lista, doOutro, copias] = await Promise.all([
    consulta(f.status, false)
      .order("proximo_ciclo", { ascending: true, nullsFirst: false })
      .order("vtex_subscription_id")
      .range(de, de + POR_PAGINA - 1),
    consulta(outro, true),
    supabase
      .from("sincronizacao")
      .select("status, iniciada_em, finalizada_em, erro, resumo")
      .eq("origem", "VTEX")
      .order("iniciada_em", { ascending: false })
      .limit(20),
  ]);

  let linhasDb: Linha[] = [];
  let total = lista.count ?? 0;
  if (lista.error) {
    // Página além do fim (PGRST103): lista vazia, mas com o total certo.
    if (lista.error.code !== "PGRST103") throw new Error(`Falha ao ler as assinaturas: ${lista.error.message}`);
    total = (await consulta(f.status, true)).count ?? 0;
  } else {
    linhasDb = (lista.data ?? []) as unknown as Linha[];
  }
  if (doOutro.error) throw new Error(`Falha ao contar as assinaturas: ${doOutro.error.message}`);
  if (copias.error) throw new Error(`Falha ao ler as sincronizações: ${copias.error.message}`);

  const bairros = await bairrosPorId([...new Set(linhasDb.map((l) => l.bairro_id).filter((b): b is number => b != null))]);
  const linhas = linhasDb.map((l) => {
    const retirada = l.tipo_endereco === "pickup";
    return {
      id: l.vtex_subscription_id,
      frequencia: l.frequencia,
      diaEntrega: l.dia_entrega,
      proximoCiclo: l.proximo_ciclo,
      pulaProximo: l.pula_proximo,
      retirada,
      cep: l.cep,
      regiao: retirada ? null : regiaoDe(l.cep, l.bairro_id != null ? bairros.get(l.bairro_id) : undefined, l.rua_id),
      situacao: l.situacao,
    };
  });

  const paraCopia = (s: { status: string; iniciada_em: string; finalizada_em: string | null; erro: string | null; resumo: unknown }): Copia => {
    const t = (s.resumo as Partial<ResumoSincronizacao> | null)?.totalVtex;
    const soma = t?.ACTIVE != null || t?.PAUSED != null ? (t?.ACTIVE ?? 0) + (t?.PAUSED ?? 0) : null;
    return { status: s.status as Copia["status"], parada: s.status === "EM_ANDAMENTO" && estaParada(s.resumo, s.iniciada_em), iniciadaEm: s.iniciada_em, finalizadaEm: s.finalizada_em, erro: s.erro, totalVtex: soma };
  };
  const hist = copias.data ?? [];
  const ok = hist.find((s) => s.status === "OK");

  return {
    linhas,
    pagina: f.pagina,
    totalPaginas: Math.max(1, Math.ceil(total / POR_PAGINA)),
    totais: { [f.status]: total, [outro]: doOutro.count ?? 0 } as Record<FiltroStatus, number>,
    ultima: hist[0] ? paraCopia(hist[0]) : null,
    ultimaOk: ok ? paraCopia(ok) : null,
  };
}

type BairroInfo = { bairro: string; cidade: string; uf: string; href: string };

/** Nome do bairro, cidade e UF (para a coluna Região). */
async function bairrosPorId(ids: number[]) {
  const bairros = new Map<number, BairroInfo>();
  if (!ids.length) return bairros;
  const supabase = await createClient();
  const b = await supabase.from("bairro").select("id, nome, cidade_id").in("id", ids);
  if (b.error) throw new Error(`Falha ao ler os bairros: ${b.error.message}`);
  const cidadeIds = [...new Set((b.data ?? []).map((x) => x.cidade_id))];
  const c = await supabase.from("cidade").select("id, nome, estado_id").in("id", cidadeIds);
  if (c.error) throw new Error(`Falha ao ler as cidades: ${c.error.message}`);
  const estadoIds = [...new Set((c.data ?? []).map((x) => x.estado_id))];
  const e = await supabase.from("estado").select("id, sigla").in("id", estadoIds);
  if (e.error) throw new Error(`Falha ao ler os estados: ${e.error.message}`);

  const cidades = new Map((c.data ?? []).map((x) => [x.id, x]));
  const estados = new Map((e.data ?? []).map((x) => [x.id, x]));
  for (const x of b.data ?? []) {
    const cid = cidades.get(x.cidade_id);
    const uf = cid ? estados.get(cid.estado_id)?.sigla : undefined;
    if (!cid || !uf) continue;
    bairros.set(x.id, {
      bairro: x.nome,
      cidade: cid.nome,
      uf,
      href: `/territorio/${uf.toLowerCase()}/${slugify(cid.nome)}/${slugify(x.nome)}`,
    });
  }
  return bairros;
}

/** Região: bairro do cadastro; senão a faixa de CEP das tabelas de frete; senão o município. */
function regiaoDe(cep: string | null, bairro: BairroInfo | undefined, ruaId: number | null): Regiao {
  if (bairro) return { tipo: "BAIRRO", ...bairro, href: ruaId ? `${bairro.href}#rua-${ruaId}` : bairro.href };
  if (!cep) return null;
  const municipio = municipioDoCep(cep);
  const faixa = faixaDoCep(cep);
  if (faixa) return { tipo: "FAIXA", ...faixa, municipio };
  return municipio ? { tipo: "MUNICIPIO", municipio } : null;
}
