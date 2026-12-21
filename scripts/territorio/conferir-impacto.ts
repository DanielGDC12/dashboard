/*
 * Conferência do impacto (Fase 2.6) com o território e as assinaturas reais.
 * Só lê: simula, nos bairros com mais assinantes ativos, (a) tirar um dia do
 * bairro e (b) fechar o bairro, e mostra PULA / DUPLICA / MUDA_DIA com exemplos
 * (ID da assinatura na VTEX, rua, dia antes → depois). Usa a mesma regra do
 * painel (src/lib/rascunho/impacto.ts).
 *
 * Uso: node --env-file=.env scripts/territorio/conferir-impacto.ts [--bairros 3] [--dia-ref 3]
 *   --dia-ref: dia ISO (1 = seg) em que a mudança passaria a valer (padrão: hoje).
 */
import { createClient } from "@supabase/supabase-js";
import { calcularImpacto, diaIsoDe, resumoImpacto, type Base, type ItemRascunho } from "../../src/lib/rascunho/impacto.ts";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const chave = process.env.SUPABASE_SECRET_KEY;
if (!url || !chave) {
  console.error("Faltam NEXT_PUBLIC_SUPABASE_URL e/ou SUPABASE_SECRET_KEY (rode com --env-file=.env).");
  process.exit(1);
}
const db = createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false } });
const opcao = (n: string) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const diaRef = Number(opcao("dia-ref") ?? diaIsoDe(hoje));
const DIA = ["", "seg", "ter", "qua", "qui", "sex", "sáb", "dom"];

async function todos<T>(q: (de: number, ate: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>) {
  const out: T[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await q(de, de + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) return out;
  }
}

type BairroAg = { bairro_id: number; cidade_id: number; nome: string; status: "ATIVO" | "INATIVO"; assinantes: number; dia_fora: number };

async function main() {
  const bairros = await todos<BairroAg>((a, b) => db.rpc("territorio_bairros").range(a, b));
  const alvo = bairros.filter((b) => b.status === "ATIVO" && b.assinantes > 0).sort((a, b) => b.assinantes - a.assinantes).slice(0, Number(opcao("bairros") ?? 3));
  if (!alvo.length) {
    console.log("Nenhum bairro ativo com assinaturas ativas ligadas a ruas. Rode a carga do território e a sincronização das assinaturas.");
    return;
  }
  const totalFora = bairros.reduce((s, b) => s + b.dia_fora, 0);
  console.log(`Assinaturas ativas com dia fora dos dias da rua (território inteiro): ${totalFora}`);
  console.log(`Dia de referência da vigência: ${DIA[diaRef]} (${diaRef})\n`);

  const cidadeIds = [...new Set(alvo.map((b) => b.cidade_id))];
  const bairroIds = alvo.map((b) => b.bairro_id);
  const [cidades, ruas, regras, assinaturas, politicas] = await Promise.all([
    db.from("cidade").select("id, status, estado(status)").in("id", cidadeIds),
    todos<{ id: number; bairro_id: number; status: "ATIVO" | "INATIVO"; segue_regra_bairro: boolean; dias: number[] | null }>((a, b) =>
      db.rpc("rascunho_ruas", { p_rua_ids: [], p_bairro_ids: bairroIds, p_cidade_ids: [] }).range(a, b),
    ),
    db
      .from("regra_entrega")
      .select("nivel, cidade_id, bairro_id, regra_entrega_dia(dia_semana)")
      .is("vigencia_fim", null)
      .or(`cidade_id.in.(${cidadeIds.join(",")}),bairro_id.in.(${bairroIds.join(",")})`),
    todos<{ id: number; vtex_subscription_id: string; rua_id: number; dia_entrega: number | null; dia_compra: number | null }>((a, b) =>
      db
        .from("assinatura")
        .select("id, vtex_subscription_id, rua_id, dia_entrega, dia_compra, rua!inner(bairro_id)")
        .eq("status", "ATIVA")
        .in("rua.bairro_id", bairroIds)
        .order("id")
        .range(a, b),
    ),
    db.from("tabela_frete").select("dia_semana, janela_dia").eq("ativa", true).not("janela_dia", "is", null).order("id"),
  ]);
  if (cidades.error || regras.error || politicas.error) throw new Error(cidades.error?.message ?? regras.error?.message ?? politicas.error?.message);

  const janelas = new Map<number, number>();
  for (const p of politicas.data ?? []) if (!janelas.has(p.dia_semana as number)) janelas.set(p.dia_semana as number, p.janela_dia as number);
  const base: Base = { janelas, estadoAtivo: new Map(), cidades: new Map(), bairros: new Map(), ruas: new Map(), dias: { CIDADE: new Map(), BAIRRO: new Map(), RUA: new Map() } };
  for (const c of (cidades.data ?? []) as unknown as { id: number; status: "ATIVO" | "INATIVO"; estado: { status: string } | null }[]) {
    base.cidades.set(c.id, { status: c.status });
    base.estadoAtivo.set(c.id, c.estado?.status === "ATIVO");
  }
  for (const b of alvo) base.bairros.set(b.bairro_id, { cidade_id: b.cidade_id, status: b.status });
  for (const r of ruas) {
    base.ruas.set(r.id, { id: r.id, bairro_id: r.bairro_id, status: r.status, segue_regra_bairro: r.segue_regra_bairro });
    if (r.dias) base.dias.RUA.set(r.id, r.dias);
  }
  for (const g of (regras.data ?? []) as { nivel: string; cidade_id: number | null; bairro_id: number | null; regra_entrega_dia: { dia_semana: number }[] }[]) {
    const d = g.regra_entrega_dia.map((x) => x.dia_semana).sort((a, b) => a - b);
    if (g.nivel === "CIDADE" && g.cidade_id) base.dias.CIDADE.set(g.cidade_id, d);
    if (g.nivel === "BAIRRO" && g.bairro_id) base.dias.BAIRRO.set(g.bairro_id, d);
  }
  const vtexId = new Map(assinaturas.map((a) => [a.id, a.vtex_subscription_id]));

  for (const b of alvo) {
    const dias = base.dias.BAIRRO.get(b.bairro_id) ?? base.dias.CIDADE.get(b.cidade_id) ?? [];
    const dasRuas = assinaturas.filter((a) => base.ruas.get(a.rua_id)?.bairro_id === b.bairro_id);
    console.log(`== ${b.nome} (bairro ${b.bairro_id}): ${dasRuas.length} assinaturas ativas, dias ${dias.map((d) => DIA[d]).join("/") || "—"}`);
    const cenarios: [string, ItemRascunho[]][] = [];
    if (dias.length > 1) cenarios.push([`tirar ${DIA[dias[0]]}`, [{ entidade_tipo: "BAIRRO", entidade_id: b.bairro_id, acao: "DIAS", valor_novo: { dias: dias.slice(1) } }]]);
    if (dias.length) {
      const troca = dias.map((d) => (d % 7) + 1);
      cenarios.push([`trocar para ${troca.map((d) => DIA[d]).join("/")}`, [{ entidade_tipo: "BAIRRO", entidade_id: b.bairro_id, acao: "DIAS", valor_novo: { dias: troca } }]]);
    }
    cenarios.push(["fechar o bairro", [{ entidade_tipo: "BAIRRO", entidade_id: b.bairro_id, acao: "INATIVAR", valor_novo: { status: "INATIVO" } }]]);
    for (const [nome, itens] of cenarios) {
      const imp = calcularImpacto(base, itens, dasRuas, diaRef);
      const r = resumoImpacto(imp);
      console.log(`  ${nome}: ${r.total} impactadas · PULA ${r.PULA} · DUPLICA ${r.DUPLICA} · MUDA_DIA ${r.MUDA_DIA}`);
      for (const tipo of ["PULA", "DUPLICA", "MUDA_DIA"] as const) {
        for (const i of imp.filter((x) => x.tipo === tipo).slice(0, 2)) {
          console.log(`    ${tipo.padEnd(8)} ${vtexId.get(i.assinatura_id)} · rua ${i.rua_id} · ${DIA[i.dia_anterior ?? 0] || "sem dia"} → ${DIA[i.dia_novo ?? 0] || "—"} (pedido ${DIA[dasRuas.find((a) => a.id === i.assinatura_id)?.dia_compra ?? 0] || "?"})`);
        }
      }
    }
    console.log("");
  }
}

main().catch((e) => {
  console.error("Falhou:", e instanceof Error ? e.message : e);
  process.exit(1);
});
