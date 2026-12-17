import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { selectTodos } from "@/lib/iota/dados";
import { assinaturaVtexSchema, normalizarCep, projetarAssinatura, type AssinaturaLocal, type AssinaturaVtex } from "./projecao";
import { TAMANHO_PAGINA, cepsDosEnderecos, listarAssinaturas, vtexConfig } from "./vtex";

/*
 * Sincronização VTEX → public.assinatura (só leitura na VTEX).
 *
 *  1. lê todas as páginas de GET /api/rns/pub/subscriptions (15 por página);
 *  2. busca o CEP de cada endereço no Master Data (só postalCode);
 *  3. resolve a rua pelo CEP no nosso cadastro (só quando o CEP é de uma rua só);
 *  4. projeta (projecao.ts) e faz upsert por vtex_subscription_id;
 *  5. registra o resultado em public.sincronizacao (só contagens).
 *
 * Grava com o service role: os usuários do painel só leem assinatura.
 * Assinaturas que somem da VTEX ficam com o sincronizado_em antigo.
 */

export type TipoSincronizacao = "AUTOMATICA" | "MANUAL" | "CARGA_INICIAL";

export type ResumoSincronizacao = {
  paginas: number;
  lidas: number;
  gravadas: number;
  /** resposta fora do formato esperado (não gravadas) */
  invalidas: number;
  porStatus: Record<string, number>;
  retirada: number;
  /** endereço sem CEP válido no Master Data */
  semCep: number;
  /** CEP que não é de nenhuma rua do território */
  cepForaDoCadastro: number;
  /** CEP de mais de uma rua (ex.: CEP geral da cidade) */
  cepAmbiguo: number;
  duracaoMs: number;
};

export type ResultadoSincronizacao = { ok: boolean; resumo: ResumoSincronizacao; erro: string | null };

const LIMITE_PAGINAS = Number(process.env.VTEX_SYNC_MAX_PAGINAS ?? 4000); // 60 mil assinaturas
const CONCORRENCIA = Math.max(1, Number(process.env.VTEX_SYNC_CONCORRENCIA ?? 3));

export async function sincronizarAssinaturas(opts: { tipo: TipoSincronizacao; usuarioEmail?: string | null }): Promise<ResultadoSincronizacao> {
  const inicio = new Date();
  const resumo: ResumoSincronizacao = {
    paginas: 0,
    lidas: 0,
    gravadas: 0,
    invalidas: 0,
    porStatus: {},
    retirada: 0,
    semCep: 0,
    cepForaDoCadastro: 0,
    cepAmbiguo: 0,
    duracaoMs: 0,
  };
  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch (err) {
    return { ok: false, resumo, erro: (err as Error).message };
  }
  let erro: string | null = null;

  try {
    const cfg = vtexConfig();
    const ruaDoCep = await carregarRuasPorCep(admin);

    const processarPagina = async (pagina: number) => {
      const brutas = await listarAssinaturas(cfg, pagina);
      const validas: AssinaturaVtex[] = [];
      for (const b of brutas) {
        const p = assinaturaVtexSchema.safeParse(b);
        if (p.success) validas.push(p.data);
        else resumo.invalidas += 1;
      }
      const residenciais = validas.filter((a) => a.shippingAddress && a.shippingAddress.addressType !== "pickup");
      const ceps = await cepsDosEnderecos(cfg, residenciais.map((a) => a.shippingAddress!.addressId));

      const linhas: AssinaturaLocal[] = validas.map((a) => {
        const cep = a.shippingAddress ? normalizarCep(ceps.get(a.shippingAddress.addressId)) : null;
        const ruas = cep ? ruaDoCep.get(cep) : undefined;
        const linha = projetarAssinatura(a, cep, ruas?.length === 1 ? ruas[0] : null);
        resumo.porStatus[linha.status] = (resumo.porStatus[linha.status] ?? 0) + 1;
        if (linha.tipo_endereco === "pickup") resumo.retirada += 1;
        else if (!linha.cep) resumo.semCep += 1;
        else if (!ruas) resumo.cepForaDoCadastro += 1;
        else if (ruas.length > 1) resumo.cepAmbiguo += 1;
        return linha;
      });

      resumo.lidas += brutas.length;
      resumo.paginas += 1;
      await gravar(admin, linhas, inicio.toISOString());
      resumo.gravadas += linhas.length;
      return brutas.length;
    };

    // Páginas em grupos de CONCORRENCIA; para na primeira página incompleta.
    let proxima = 1;
    let fim = false;
    while (!fim) {
      if (proxima > LIMITE_PAGINAS) throw new Error(`Parou em ${LIMITE_PAGINAS} páginas (VTEX_SYNC_MAX_PAGINAS).`);
      const grupo = Array.from({ length: CONCORRENCIA }, (_, i) => proxima + i);
      proxima += CONCORRENCIA;
      const tamanhos = await Promise.all(grupo.map(processarPagina));
      fim = tamanhos.some((n) => n < TAMANHO_PAGINA);
    }
  } catch (err) {
    erro = (err as Error).message.slice(0, 500);
    console.error("[assinaturas] sincronização", erro);
  }

  resumo.duracaoMs = Date.now() - inicio.getTime();
  const { error } = await admin.from("sincronizacao").insert({
    usuario_email: opts.usuarioEmail ?? null,
    tipo: opts.tipo,
    origem: "VTEX",
    status: erro ? "FALHA" : "OK",
    registros_lidos: resumo.lidas,
    erro,
    resumo,
    iniciada_em: inicio.toISOString(),
    finalizada_em: new Date().toISOString(),
  });
  if (error) console.error("[assinaturas] registrar sincronização", error.message);

  return { ok: !erro, resumo, erro };
}

/** CEP → ids das ruas do território com aquele CEP. */
async function carregarRuasPorCep(admin: ReturnType<typeof createAdminClient>) {
  const ruas = await selectTodos<{ id: number; cep: string }>((de, ate) =>
    admin.from("rua").select("id, cep").order("id").range(de, ate),
  );
  const mapa = new Map<string, number[]>();
  for (const r of ruas) {
    const cep = normalizarCep(r.cep);
    if (!cep) continue;
    mapa.set(cep, [...(mapa.get(cep) ?? []), r.id]);
  }
  return mapa;
}

async function gravar(admin: ReturnType<typeof createAdminClient>, linhas: AssinaturaLocal[], sincronizadoEm: string) {
  if (!linhas.length) return;
  const { error } = await admin
    .from("assinatura")
    .upsert(
      linhas.map((l) => ({ ...l, sincronizado_em: sincronizadoEm })),
      { onConflict: "vtex_subscription_id" },
    );
  if (error) throw new Error(`Falha ao gravar assinaturas: ${error.message}`);
}
