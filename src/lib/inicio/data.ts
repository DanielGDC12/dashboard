import "server-only";
import { requireUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { getFeriados } from "@/lib/feriados/data";
import { nacionaisForaDaVtex } from "@/lib/feriados/feriados";
import { somarDias } from "@/lib/assinaturas/entregas";
import { estaParada } from "@/lib/assinaturas/sincronizar";
import type { Situacao } from "@/lib/assinaturas/area";
import type { StatusPub } from "@/lib/publicacoes/data";

/*
 * Home do painel: o que pede atenção e as últimas publicações. Lê com a sessão do
 * usuário (RLS). Só contagens de assinaturas: nenhum dado pessoal.
 */

const PAGE = 1000;

/** Situações de assinatura ativa que alguém precisa resolver, da mais grave à menos. */
export const SITUACOES_ATENCAO = ["FECHADA", "FORA_DO_CADASTRO", "DIA_FORA", "CEP_AMBIGUO", "SEM_CEP"] as const satisfies readonly Situacao[];
export type SituacaoAtencao = (typeof SITUACOES_ATENCAO)[number];

export type Atencao = {
  situacoes: { situacao: SituacaoAtencao; total: number }[];
  /** políticas de envio que a última leitura da VTEX não conseguiu aplicar por inteiro */
  politicas: { nome: string; uf: string; aviso: string }[];
  /** última cópia das assinaturas que terminou bem */
  copiaEm: string | null;
  /** a tentativa mais recente falhou (depois da última boa) */
  copiaFalhou: { em: string; erro: string | null } | null;
  /** cópia em andamento; `parada`: a etapa foi cortada e ninguém continuou */
  copiaAndando: { desde: string; parada: boolean } | null;
  feriados: {
    /** já houve uma leitura boa dos feriados da VTEX */
    lidos: boolean;
    /** erro da leitura mais recente */
    erro: string | null;
    /** feriados nacionais dos próximos dias que a loja não tem no cadastro */
    faltam: { data: string; nome: string }[];
  };
};

/** Antecedência do aviso de feriado nacional sem cadastro na VTEX. */
const DIAS_AVISO_FERIADO = 30;

export async function getAtencao(): Promise<Atencao> {
  await requireUser();
  const supabase = await createClient();

  async function situacoes() {
    const conta = new Map<SituacaoAtencao, number>();
    for (let de = 0; ; de += PAGE) {
      const { data, error } = await supabase
        .from("vw_assinatura_area")
        .select("situacao")
        .eq("status", "ATIVA")
        .in("situacao", [...SITUACOES_ATENCAO])
        .order("id")
        .range(de, de + PAGE - 1);
      if (error) throw new Error(`[inicio] vw_assinatura_area: ${error.message}`);
      for (const l of data) {
        const s = l.situacao as SituacaoAtencao;
        conta.set(s, (conta.get(s) ?? 0) + 1);
      }
      if (data.length < PAGE) break;
    }
    return SITUACOES_ATENCAO.map((situacao) => ({ situacao, total: conta.get(situacao) ?? 0 })).filter((s) => s.total > 0);
  }

  const copias = (status: "OK" | "FALHA" | "EM_ANDAMENTO") =>
    supabase
      .from("sincronizacao")
      .select("iniciada_em, finalizada_em, erro, resumo")
      .eq("origem", "VTEX")
      .eq("status", status)
      .order("iniciada_em", { ascending: false })
      .limit(1)
      .maybeSingle();

  const [porSituacao, politicas, ok, falha, andando, cadastro] = await Promise.all([
    situacoes(),
    supabase.from("tabela_frete").select("nome, uf, aviso").eq("ativa", true).not("aviso", "is", null).order("uf").order("dia_semana"),
    copias("OK"),
    copias("FALHA"),
    copias("EM_ANDAMENTO"),
    getFeriados(),
  ]);
  for (const r of [politicas, ok, falha, andando]) if (r.error) throw new Error(`[inicio] ${r.error.message}`);

  // Com uma cópia nova em andamento, a falha anterior já não pede nada.
  const falhouDepois = !andando.data && falha.data && (!ok.data || falha.data.iniciada_em > ok.data.iniciada_em) ? falha.data : null;
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  return {
    situacoes: porSituacao,
    politicas: (politicas.data ?? []).map((p) => ({ nome: p.nome ?? "Política sem nome", uf: p.uf, aviso: p.aviso as string })),
    copiaEm: ok.data ? (ok.data.finalizada_em ?? ok.data.iniciada_em) : null,
    copiaFalhou: falhouDepois ? { em: falhouDepois.iniciada_em, erro: falhouDepois.erro } : null,
    copiaAndando: andando.data
      ? { desde: andando.data.iniciada_em, parada: estaParada(andando.data.resumo, andando.data.iniciada_em) }
      : null,
    feriados: {
      lidos: cadastro.lidoEm != null,
      erro: cadastro.erro,
      faltam: cadastro.lidoEm ? nacionaisForaDaVtex(cadastro.feriados, hoje, somarDias(hoje, DIAS_AVISO_FERIADO)) : [],
    },
  };
}

export type PublicacaoResumo = { id: number; status: StatusPub; tipo: string; totalItens: number; em: string };

export async function getUltimasPublicacoes(n = 3): Promise<PublicacaoResumo[]> {
  await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("publicacao")
    .select("id, status, tipo, total_itens, criado_em, publicado_em")
    .order("id", { ascending: false })
    .limit(n);
  if (error) throw new Error(`[inicio] publicacao: ${error.message}`);
  return data.map((p) => ({
    id: p.id,
    status: p.status as StatusPub,
    tipo: p.tipo,
    totalItens: p.total_itens,
    em: p.publicado_em ?? p.criado_em,
  }));
}
