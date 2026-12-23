import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { assinaturaVtexSchema, normalizarCep, projetarAssinatura, type AssinaturaLocal, type AssinaturaVtex } from "./projecao";
import { PrazoEsgotado, TAMANHO_PAGINA, buscarAssinatura, cepsDosEnderecos, listarPorStatus, vtexConfig, type StatusConsulta } from "./vtex";

/*
 * Sincronização VTEX → public.assinatura (só leitura na VTEX), em etapas.
 *
 *  1. ACTIVE e PAUSED: lê as páginas de GET /api/rns/pub/subscriptions (15 por
 *     página, CONCORRENCIA em paralelo), busca o CEP no Master Data (só
 *     postalCode), resolve a rua pelo CEP, projeta (projecao.ts, sem dados
 *     pessoais) e faz upsert com sincronizado_em = início da sincronização;
 *  2. CONFERIR: as ATIVA/PAUSADA do banco que não vieram na lista (cancelada,
 *     expirada, ou pulada pela paginação instável da VTEX) são lidas uma a uma
 *     pelo ID; 404 = não existe mais, fica EXCLUIDA (não apaga: análises de
 *     impacto apontam para a linha);
 *  3. registra o resumo em public.sincronizacao (só contagens).
 *
 * Etapas: o plano Hobby da Vercel corta a função em 300 s. Cada etapa roda até
 * `prazo`, guarda o cursor em sincronizacao.resumo e devolve `continuar`; a rota
 * do cron chama a próxima etapa. Uma sincronização por vez (EM_ANDAMENTO).
 * Uma etapa cortada no meio deixa a linha EM_ANDAMENTO: a próxima chamada do cron
 * retoma do cursor em vez de recomeçar (RETOMAR_MS).
 *
 * Grava com o service role: os usuários do painel só leem assinatura.
 */

export type TipoSincronizacao = "AUTOMATICA" | "MANUAL" | "CARGA_INICIAL";

type Admin = ReturnType<typeof createAdminClient>;
type Fase = StatusConsulta | "CONFERIR" | "FIM";
const ORDEM_FASES: Fase[] = ["ACTIVE", "PAUSED", "CONFERIR", "FIM"];

type Cursor = {
  fase: Fase;
  /** próxima página da lista (fases ACTIVE/PAUSED) */
  pagina: number;
  /** última página pelo x-total-count da primeira página (null = ainda não lida) */
  ultimaPagina: number | null;
  /** último vtex_subscription_id conferido (fase CONFERIR) */
  ultimoId: string;
};

export type ResumoSincronizacao = {
  etapas: number;
  paginas: number;
  /** itens lidos nas listas (pode repetir: a ordem da VTEX é instável) */
  lidas: number;
  /** itens fora do formato esperado (não gravados) */
  invalidas: number;
  /** total de cada status informado pela VTEX (x-total-count) */
  totalVtex: Partial<Record<StatusConsulta, number>>;
  /** fora da lista, conferidas pelo ID */
  conferidas: number;
  /** 404 na VTEX: marcadas EXCLUIDA */
  excluidas: number;
  /** linhas atualizadas nesta sincronização (únicas), contadas no fim */
  copiadas: number | null;
  retirada: number;
  /** endereço sem CEP válido no Master Data */
  semCep: number;
  /** CEP que não é de nenhuma rua do território */
  cepForaDoCadastro: number;
  /** CEP de mais de uma rua (ex.: CEP geral da cidade) */
  cepAmbiguo: number;
  duracaoMs: number;
  atualizadoEm: string;
  cursor: Cursor;
};

const LIMITE_PAGINAS = Number(process.env.VTEX_SYNC_MAX_PAGINAS ?? 4000); // por status
const CONCORRENCIA = Math.max(1, Number(process.env.VTEX_SYNC_CONCORRENCIA ?? 3));
const MAX_ETAPAS = Math.max(1, Number(process.env.VTEX_SYNC_MAX_ETAPAS ?? 20));
/** EM_ANDAMENTO sem atualizar há mais que isso = etapa interrompida. */
const ABANDONADA_MS = 10 * 60_000;
/** Interrompida há menos que isso desde o início: retoma. Mais velha: recomeça. */
const RETOMAR_MS = 12 * 60 * 60_000;
/** Tempo extra, depois do prazo, para terminar o grupo de páginas que já começou. */
const TOLERANCIA_MS = 30_000;

/** Não grava nada há mais de ABANDONADA_MS: a etapa foi cortada. */
export function estaParada(resumo: unknown, iniciadaEm: string) {
  const visto = Date.parse((resumo as Partial<ResumoSincronizacao> | null)?.atualizadoEm ?? iniciadaEm);
  return Date.now() - visto >= ABANDONADA_MS;
}

function resumoInicial(): ResumoSincronizacao {
  return {
    etapas: 0,
    paginas: 0,
    lidas: 0,
    invalidas: 0,
    totalVtex: {},
    conferidas: 0,
    excluidas: 0,
    copiadas: null,
    retirada: 0,
    semCep: 0,
    cepForaDoCadastro: 0,
    cepAmbiguo: 0,
    duracaoMs: 0,
    atualizadoEm: new Date().toISOString(),
    cursor: { fase: "ACTIVE", pagina: 1, ultimaPagina: null, ultimoId: "" },
  };
}

export type Abertura = { ok: true; id: number } | { ok: false; motivo: string };

/** Abre uma sincronização nova, retoma uma interrompida ou confirma a retomada de `continuar`. */
export async function abrirSincronizacao(opts: { tipo: TipoSincronizacao; continuar?: number | null; usuarioEmail?: string | null }): Promise<Abertura> {
  const admin = createAdminClient();

  if (opts.continuar != null) {
    const { data, error } = await admin.from("sincronizacao").select("id, status").eq("id", opts.continuar).maybeSingle();
    if (error) return { ok: false, motivo: error.message };
    if (!data || data.status !== "EM_ANDAMENTO") return { ok: false, motivo: `Sincronização ${opts.continuar} não está em andamento.` };
    return { ok: true, id: data.id };
  }

  const { data: abertas, error: e1 } = await admin
    .from("sincronizacao")
    .select("id, resumo, iniciada_em")
    .eq("origem", "VTEX")
    .eq("status", "EM_ANDAMENTO")
    .order("id", { ascending: false });
  if (e1) return { ok: false, motivo: e1.message };
  for (const s of abertas ?? []) {
    const etapas = (s.resumo as Partial<ResumoSincronizacao> | null)?.etapas ?? 0;
    if (!estaParada(s.resumo, s.iniciada_em)) return { ok: false, motivo: `Já há uma sincronização em andamento (${s.id}).` };
    if (etapas < MAX_ETAPAS && Date.now() - Date.parse(s.iniciada_em) < RETOMAR_MS) {
      console.info("[assinaturas] retomando a sincronização interrompida", s.id);
      return { ok: true, id: s.id };
    }
    await finalizar(admin, s.id, (s.resumo as ResumoSincronizacao | null) ?? resumoInicial(), s.iniciada_em, "Interrompida: a etapa parou de responder.");
  }

  const { data, error } = await admin
    .from("sincronizacao")
    .insert({ usuario_email: opts.usuarioEmail ?? null, tipo: opts.tipo, origem: "VTEX", status: "EM_ANDAMENTO", resumo: resumoInicial() })
    .select("id")
    .single();
  if (error) return { ok: false, motivo: error.message };
  return { ok: true, id: data.id };
}

/**
 * Roda uma etapa até `prazo` (epoch ms). `continuar`: falta etapa.
 * Erros encerram a sincronização como FALHA (o que já foi gravado fica).
 */
export async function executarEtapa(id: number, prazo: number): Promise<{ continuar: boolean; erro: string | null }> {
  const admin = createAdminClient();
  const { data: linha, error } = await admin.from("sincronizacao").select("status, resumo, iniciada_em").eq("id", id).maybeSingle();
  if (error || !linha) return { continuar: false, erro: error?.message ?? `Sincronização ${id} não encontrada.` };
  if (linha.status !== "EM_ANDAMENTO") return { continuar: false, erro: null };

  let resumo: ResumoSincronizacao = { ...resumoInicial(), ...(linha.resumo as Partial<ResumoSincronizacao> | null) };
  // sincronizado_em de tudo que esta sincronização gravar (ms, sem fuso, para comparar igual)
  const inicio = new Date(linha.iniciada_em).toISOString();
  resumo.etapas += 1;
  await salvar(admin, id, resumo).catch(() => undefined); // conta a etapa e mostra que está viva

  try {
    if (resumo.etapas > MAX_ETAPAS) throw new Error(`Passou de ${MAX_ETAPAS} etapas (VTEX_SYNC_MAX_ETAPAS).`);
    const cfg = { ...vtexConfig(), limite: prazo + TOLERANCIA_MS };
    const ctx: Contexto = { admin, cfg, ruaDoCep: new Map(), resumo, inicio };

    while (Date.now() < prazo) {
      const fase = resumo.cursor.fase;
      if (fase === "FIM") break;
      const antes = structuredClone(resumo);
      let terminou: boolean;
      try {
        terminou = fase === "CONFERIR" ? await conferirLote(ctx) : await lerGrupo(ctx, fase);
      } catch (err) {
        if (!(err instanceof PrazoEsgotado)) throw err;
        // O grupo ficou pela metade: volta ao cursor e às contagens de antes; a próxima etapa repete.
        resumo = antes;
        await salvar(admin, id, resumo);
        break;
      }
      if (terminou) resumo.cursor = { fase: ORDEM_FASES[ORDEM_FASES.indexOf(fase) + 1], pagina: 1, ultimaPagina: null, ultimoId: "" };
      await salvar(admin, id, resumo);
    }

    if (resumo.cursor.fase !== "FIM") return { continuar: true, erro: null };

    const { count } = await admin.from("assinatura").select("id", { count: "exact", head: true }).eq("sincronizado_em", inicio);
    resumo.copiadas = count ?? null;
    await finalizar(admin, id, resumo, linha.iniciada_em, null);
    return { continuar: false, erro: null };
  } catch (err) {
    const msg = (err as Error).message.slice(0, 500);
    console.error("[assinaturas] sincronização", id, msg);
    await finalizar(admin, id, resumo, linha.iniciada_em, msg);
    return { continuar: false, erro: msg };
  }
}

/** Encerra como FALHA (ex.: a rota não conseguiu chamar a próxima etapa). */
export async function marcarFalha(id: number, erro: string) {
  const admin = createAdminClient();
  const { data } = await admin.from("sincronizacao").select("status, resumo, iniciada_em").eq("id", id).maybeSingle();
  if (data?.status === "EM_ANDAMENTO") await finalizar(admin, id, (data.resumo as ResumoSincronizacao) ?? resumoInicial(), data.iniciada_em, erro);
}

// -----------------------------------------------------------------------------

type Contexto = {
  admin: Admin;
  cfg: ReturnType<typeof vtexConfig>;
  /** cache CEP → ids das ruas com aquele CEP (lido por lote, só os CEPs das assinaturas) */
  ruaDoCep: Map<string, number[]>;
  resumo: ResumoSincronizacao;
  inicio: string;
};

/** Um grupo de páginas da lista de um status. true = acabou a lista. */
async function lerGrupo(ctx: Contexto, status: StatusConsulta): Promise<boolean> {
  const c = ctx.resumo.cursor;
  if (c.pagina > LIMITE_PAGINAS) throw new Error(`Parou em ${LIMITE_PAGINAS} páginas de ${status} (VTEX_SYNC_MAX_PAGINAS).`);
  const ultima = Math.min(c.ultimaPagina ?? Infinity, LIMITE_PAGINAS);
  const paginas = Array.from({ length: CONCORRENCIA }, (_, i) => c.pagina + i).filter((p) => p <= ultima);
  if (!paginas.length) return true;

  const lidas = await Promise.all(
    paginas.map(async (p) => {
      const { itens, total } = await listarPorStatus(ctx.cfg, status, p);
      await projetarEGravar(ctx, itens);
      return { n: itens.length, total };
    }),
  );
  ctx.resumo.paginas += paginas.length;

  const total = lidas.find((l) => l.total != null)?.total ?? null;
  if (total != null) {
    ctx.resumo.totalVtex[status] = total;
    c.ultimaPagina ??= Math.max(1, Math.ceil(total / TAMANHO_PAGINA));
  }
  c.pagina = paginas[paginas.length - 1] + 1;
  // Sem total: para na primeira página incompleta.
  return c.ultimaPagina != null ? c.pagina > c.ultimaPagina : lidas.some((l) => l.n < TAMANHO_PAGINA);
}

/** Um lote de ATIVA/PAUSADA que não vieram na lista, lidas pelo ID. true = não sobrou nenhuma. */
async function conferirLote(ctx: Contexto): Promise<boolean> {
  const c = ctx.resumo.cursor;
  const { data, error } = await ctx.admin
    .from("assinatura")
    .select("vtex_subscription_id")
    .in("status", ["ATIVA", "PAUSADA"])
    .or(`sincronizado_em.is.null,sincronizado_em.lt."${ctx.inicio}"`)
    .gt("vtex_subscription_id", c.ultimoId)
    .order("vtex_subscription_id")
    .limit(CONCORRENCIA * TAMANHO_PAGINA);
  if (error) throw new Error(`Falha ao ler as assinaturas a conferir: ${error.message}`);
  const ids = (data ?? []).map((x) => x.vtex_subscription_id as string);
  if (!ids.length) return true;

  const brutas: unknown[] = [];
  const sumiram: string[] = [];
  for (let i = 0; i < ids.length; i += CONCORRENCIA) {
    const grupo = ids.slice(i, i + CONCORRENCIA);
    const r = await Promise.all(grupo.map((id) => buscarAssinatura(ctx.cfg, id)));
    r.forEach((b, j) => {
      if (b === null) sumiram.push(grupo[j]);
      else if (b !== undefined) brutas.push(b);
    });
  }
  // 404 em todas de um lote grande = rota ou permissão errada, não exclusão em massa.
  if (sumiram.length === ids.length && ids.length >= 5) {
    throw new Error(`A VTEX respondeu 404 para todas as ${ids.length} assinaturas conferidas. Nada foi marcado; confira a rota e a app key.`);
  }
  await projetarEGravar(ctx, brutas, false);
  if (sumiram.length) {
    const { error: e2 } = await ctx.admin
      .from("assinatura")
      .update({ status: "EXCLUIDA", sincronizado_em: ctx.inicio })
      .in("vtex_subscription_id", sumiram);
    if (e2) throw new Error(`Falha ao marcar assinaturas que não existem mais: ${e2.message}`);
  }
  ctx.resumo.conferidas += ids.length;
  ctx.resumo.excluidas += sumiram.length;
  c.ultimoId = ids[ids.length - 1];
  return false;
}

/** Valida, busca o CEP, projeta e faz upsert. Nada do corpo bruto sai daqui. */
async function projetarEGravar(ctx: Contexto, brutas: unknown[], daLista = true) {
  const { resumo } = ctx;
  const validas = new Map<string, AssinaturaVtex>();
  for (const b of brutas) {
    const p = assinaturaVtexSchema.safeParse(b);
    if (p.success) validas.set(p.data.id, p.data);
    else resumo.invalidas += 1;
  }
  if (daLista) resumo.lidas += brutas.length;

  const lista = [...validas.values()];
  const residenciais = lista.filter((a) => a.shippingAddress && a.shippingAddress.addressType !== "pickup");
  const ceps = await cepsDosEnderecos(ctx.cfg, residenciais.map((a) => a.shippingAddress!.addressId));

  await carregarRuasDosCeps(ctx, [...ceps.values()]);

  const linhas: AssinaturaLocal[] = lista.map((a) => {
    const cep = a.shippingAddress ? normalizarCep(ceps.get(a.shippingAddress.addressId)) : null;
    const achadas = cep ? ctx.ruaDoCep.get(cep) : undefined;
    const ruas = achadas?.length ? achadas : undefined;
    const linha = projetarAssinatura(a, cep, ruas?.length === 1 ? ruas[0] : null);
    if (linha.tipo_endereco === "pickup") resumo.retirada += 1;
    else if (!linha.cep) resumo.semCep += 1;
    else if (!ruas) resumo.cepForaDoCadastro += 1;
    else if (ruas.length > 1) resumo.cepAmbiguo += 1;
    return linha;
  });
  if (!linhas.length) return;

  const { error } = await ctx.admin
    .from("assinatura")
    .upsert(
      linhas.map((l) => ({ ...l, sincronizado_em: ctx.inicio })),
      { onConflict: "vtex_subscription_id" },
    );
  if (error) throw new Error(`Falha ao gravar assinaturas: ${error.message}`);
}

/**
 * CEP → ids das ruas do território com aquele CEP, só para os CEPs do lote
 * (o território real tem ~123 mil ruas: não dá para ler todas a cada etapa).
 */
async function carregarRuasDosCeps(ctx: Contexto, brutos: (string | null | undefined)[]) {
  const faltam = [...new Set(brutos.map((c) => normalizarCep(c)).filter((c): c is string => !!c && !ctx.ruaDoCep.has(c)))];
  for (let i = 0; i < faltam.length; i += 200) {
    const grupo = faltam.slice(i, i + 200);
    const { data, error } = await ctx.admin.from("rua").select("id, cep").in("cep", grupo);
    if (error) throw new Error(`Falha ao ler as ruas dos CEPs: ${error.message}`);
    for (const c of grupo) ctx.ruaDoCep.set(c, []);
    for (const r of data ?? []) {
      const cep = normalizarCep(r.cep as string);
      if (cep) ctx.ruaDoCep.get(cep)?.push(r.id as number);
    }
  }
}

async function salvar(admin: Admin, id: number, resumo: ResumoSincronizacao) {
  resumo.atualizadoEm = new Date().toISOString();
  const { error } = await admin.from("sincronizacao").update({ resumo, registros_lidos: resumo.lidas }).eq("id", id);
  if (error) throw new Error(`Falha ao salvar o andamento: ${error.message}`);
}

async function finalizar(admin: Admin, id: number, resumo: ResumoSincronizacao, iniciadaEm: string, erro: string | null) {
  const agora = new Date();
  resumo.atualizadoEm = agora.toISOString();
  resumo.duracaoMs = agora.getTime() - Date.parse(iniciadaEm);
  const { error } = await admin
    .from("sincronizacao")
    .update({ status: erro ? "FALHA" : "OK", erro, resumo, registros_lidos: resumo.lidas, finalizada_em: agora.toISOString() })
    .eq("id", id);
  if (error) console.error("[assinaturas] registrar sincronização", id, error.message);
}
