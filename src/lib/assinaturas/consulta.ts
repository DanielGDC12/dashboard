import "server-only";
import { requireUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { faixaDoCep, municipioDoCep } from "@/lib/mapa/ceps";
import { slugify } from "@/lib/territorio/status";
import { situacaoNaArea, type RuaArea, type Situacao } from "./area";
import { assinaturaVtexSchema, normalizarCep, projetarAssinatura, type AssinaturaVtex, type Frequencia } from "./projecao";
import { TAMANHO_PAGINA, cepsDosEnderecos, listarPorStatus, vtexConfig, type StatusConsulta } from "./vtex";

/*
 * Aba Assinaturas: consulta AO VIVO na VTEX (sem cron e sem gravar no banco).
 *
 * LGPD: a resposta da VTEX traz e-mail, nome, endereço, pagamento e itens do
 * cliente. Nada disso sai desta função: cada item passa pelo schema da projeção
 * (projecao.ts), que só lê status, plano, datas e o addressId; o addressId só
 * serve para pedir o CEP ao Master Data (só `postalCode`) e não é devolvido.
 * Nada é gravado, logado nem cacheado (fetch com no-store). A tela recebe só o
 * que está em `LinhaAssinatura`.
 *
 * Uma tela = PAGINAS_POR_TELA páginas da VTEX (15 cada) em paralelo.
 */

export type FiltroStatus = "ATIVA" | "PAUSADA";

const PARA_VTEX: Record<FiltroStatus, StatusConsulta> = { ATIVA: "ACTIVE", PAUSADA: "PAUSED" };
const PAGINAS_POR_TELA = 3;
export const POR_TELA = PAGINAS_POR_TELA * TAMANHO_PAGINA;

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

export type ConsultaAssinaturas = {
  filtro: FiltroStatus;
  pagina: number;
  totalPaginas: number;
  /** total de cada status na VTEX (null se a VTEX não informou) */
  totais: Record<FiltroStatus, number | null>;
  linhas: LinhaAssinatura[];
  /** itens repetidos entre as páginas da VTEX desta tela (ordem instável) */
  repetidas: number;
  /** itens fora do formato esperado (não exibidos) */
  invalidas: number;
  consultadoEm: string;
};

type Projetada = { a: AssinaturaVtex; cep: string | null };

/** Uma página da VTEX: projeção + CEP. Devolve só o necessário (sem o corpo bruto). */
async function lerPagina(cfg: ReturnType<typeof vtexConfig>, status: StatusConsulta, pagina: number) {
  const { itens, total } = await listarPorStatus(cfg, status, pagina);
  const validas: AssinaturaVtex[] = [];
  let invalidas = 0;
  for (const bruto of itens) {
    const p = assinaturaVtexSchema.safeParse(bruto);
    if (p.success) validas.push(p.data);
    else invalidas += 1;
  }
  const residenciais = validas.filter((a) => a.shippingAddress && a.shippingAddress.addressType !== "pickup");
  const ceps = await cepsDosEnderecos(cfg, residenciais.map((a) => a.shippingAddress!.addressId));
  const projetadas: Projetada[] = validas.map((a) => ({
    a,
    cep: a.shippingAddress ? normalizarCep(ceps.get(a.shippingAddress.addressId)) : null,
  }));
  return { projetadas, total, invalidas };
}

type BairroInfo = { bairro: string; cidade: string; uf: string; href: string };

/** Ruas do cadastro com esses CEPs + nome do bairro/cidade/UF (sessão do usuário, RLS). */
async function areasDosCeps(ceps: string[]) {
  const ruas: RuaArea[] = [];
  const bairros = new Map<number, BairroInfo>();
  if (!ceps.length) return { ruas, bairros };

  const supabase = await createClient();
  const r = await supabase.from("vw_regra_efetiva_rua").select("rua_id, bairro_id, cep, dias, ativa_efetiva").in("cep", ceps);
  if (r.error) throw new Error(`Falha ao ler as ruas do cadastro: ${r.error.message}`);
  for (const x of r.data ?? []) ruas.push({ ...x, cep: normalizarCep(x.cep) ?? x.cep } as RuaArea);

  const bairroIds = [...new Set(ruas.map((x) => x.bairro_id))];
  if (!bairroIds.length) return { ruas, bairros };
  const b = await supabase.from("bairro").select("id, nome, cidade_id").in("id", bairroIds);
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
  return { ruas, bairros };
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

export async function consultarAssinaturas(filtro: FiltroStatus, pagina: number): Promise<ConsultaAssinaturas> {
  await requireUser();
  const cfg = vtexConfig();
  const outro: FiltroStatus = filtro === "ATIVA" ? "PAUSADA" : "ATIVA";
  const paginasVtex = Array.from({ length: PAGINAS_POR_TELA }, (_, i) => (pagina - 1) * PAGINAS_POR_TELA + i + 1);

  const [lidas, totalOutro] = await Promise.all([
    Promise.all(paginasVtex.map((p) => lerPagina(cfg, PARA_VTEX[filtro], p))),
    // Só para o número no filtro: os itens desta chamada são descartados sem projetar.
    listarPorStatus(cfg, PARA_VTEX[outro], 1)
      .then((r) => r.total)
      .catch(() => null),
  ]);

  const vistos = new Set<string>();
  const projetadas: Projetada[] = [];
  let repetidas = 0;
  for (const l of lidas) {
    for (const p of l.projetadas) {
      if (vistos.has(p.a.id)) repetidas += 1;
      else {
        vistos.add(p.a.id);
        projetadas.push(p);
      }
    }
  }

  const ceps = [...new Set(projetadas.map((p) => p.cep).filter((c): c is string => !!c))];
  const { ruas, bairros } = await areasDosCeps(ceps);

  const linhas: LinhaAssinatura[] = projetadas.map(({ a, cep }) => {
    const l = projetarAssinatura(a, cep, null);
    const area = situacaoNaArea({ tipo_endereco: l.tipo_endereco, cep: l.cep, dia_entrega: l.dia_entrega }, ruas);
    return {
      id: l.vtex_subscription_id,
      frequencia: l.frequencia,
      diaEntrega: l.dia_entrega,
      proximoCiclo: l.proximo_ciclo,
      pulaProximo: l.pula_proximo,
      retirada: l.tipo_endereco === "pickup",
      cep: l.cep,
      regiao: l.tipo_endereco === "pickup" ? null : regiaoDe(l.cep, area.bairroId != null ? bairros.get(area.bairroId) : undefined, area.ruaId),
      situacao: area.situacao,
    };
  });

  const total = lidas[0]?.total ?? null;
  return {
    filtro,
    pagina,
    totalPaginas: total != null ? Math.max(1, Math.ceil(total / POR_TELA)) : pagina,
    totais: { [filtro]: total, [outro]: totalOutro } as Record<FiltroStatus, number | null>,
    linhas,
    repetidas,
    invalidas: lidas.reduce((n, l) => n + l.invalidas, 0),
    consultadoEm: new Date().toISOString(),
  };
}
