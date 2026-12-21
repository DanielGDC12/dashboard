/*
 * Carga do território real (Fase 2): CNEFE 2022 (bucket `cnefe` do Supabase) +
 * tabelas de frete da VTEX (já no banco) → estado, cidade, bairro, rua e regras.
 * Regras de geração em src/lib/territorio/gerar.ts.
 *
 * Uso (na raiz do repo; Node 22.18+):
 *   node --env-file=.env scripts/territorio/carregar-territorio.ts              # só simula e mostra o resumo
 *   node --env-file=.env scripts/territorio/carregar-territorio.ts --confirmar  # apaga o território atual e grava o novo
 *
 * Opções:
 *   --bucket cnefe                          bucket do Storage (ou env CNEFE_BUCKET; padrão: cnefe)
 *   --caminhos 2022/RJ/a.csv.gz,2022/SP/b.csv.gz   objetos no bucket (ou env CNEFE_CAMINHOS; padrão: os dois abaixo)
 *   Sem bucket/caminhos informados, se o padrão não existir, procura em todos os buckets
 *   os arquivos cnefe2022_rj_ruas.csv.gz e cnefe2022_sp_ruas.csv.gz.
 *   --arquivos .dados/cnefe-rj/x.csv.gz,... lê do disco em vez do bucket
 *
 * ATENÇÃO (--confirmar): apaga estados, cidades, bairros, ruas, regras e TODAS as
 * publicações, rascunhos e análises de impacto (elas apontam para o território
 * antigo). As assinaturas ficam e são ligadas de novo às ruas pelo CEP.
 * Precisa de NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SECRET_KEY (service role).
 */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createClient } from "@supabase/supabase-js";
import { gerarTerritorio, lerCnefeCsv, type FaixaPolitica, type LinhaCnefe } from "../../src/lib/territorio/gerar.ts";

const CAMINHOS_PADRAO = ["2022/RJ/cnefe2022_rj_ruas.csv.gz", "2022/SP/cnefe2022_sp_ruas.csv.gz"];
const LOTE = 2000;

function opcao(nome: string) {
  const i = process.argv.indexOf(`--${nome}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}
const confirmar = process.argv.includes("--confirmar");

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const chave = process.env.SUPABASE_SECRET_KEY;
if (!url || !chave) {
  console.error("Faltam NEXT_PUBLIC_SUPABASE_URL e/ou SUPABASE_SECRET_KEY (rode com --env-file=.env).");
  process.exit(1);
}
const db = createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false } });

function hojeSP() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

function texto(buf: Buffer, nome: string) {
  return (nome.endsWith(".gz") ? gunzipSync(buf) : buf).toString("utf8");
}

async function lerCnefe(): Promise<LinhaCnefe[]> {
  const arquivos = opcao("arquivos");
  const linhas: LinhaCnefe[] = [];
  if (arquivos) {
    for (const a of arquivos.split(",")) {
      const l = lerCnefeCsv(texto(readFileSync(a), a));
      console.log(`  ${a}: ${l.length.toLocaleString("pt-BR")} linhas`);
      for (const x of l) linhas.push(x);
    }
    return linhas;
  }
  const bucketInformado = opcao("bucket") ?? process.env.CNEFE_BUCKET;
  const caminhosInformados = (opcao("caminhos") ?? process.env.CNEFE_CAMINHOS)?.split(",").map((c) => c.trim()).filter(Boolean);
  let alvos = caminhosInformados ?? CAMINHOS_PADRAO;
  let bucket = bucketInformado ?? "cnefe";
  const primeiro = await db.storage.from(bucket).download(alvos[0]);
  if (primeiro.error && !caminhosInformados) {
    console.log(`  ${bucket}/${alvos[0]} não encontrado (${primeiro.error.message}); procurando nos buckets...`);
    const achado = await procurarCnefe(bucketInformado);
    if (!achado) throw new Error(`Não achei os arquivos do CNEFE. ${await listarBuckets()} Use --bucket e --caminhos.`);
    ({ bucket, caminhos: alvos } = achado);
  }
  for (const c of alvos) {
    const { data, error } = await db.storage.from(bucket).download(c);
    if (error || !data) throw new Error(`Não consegui baixar ${bucket}/${c}: ${error?.message ?? "sem dados"}. ${await listarBuckets()}`);
    const l = lerCnefeCsv(texto(Buffer.from(await data.arrayBuffer()), c));
    console.log(`  ${bucket}/${c}: ${l.length.toLocaleString("pt-BR")} linhas`);
    for (const x of l) linhas.push(x);
  }
  return linhas;
}

const NOMES_CNEFE = ["cnefe2022_rj_ruas.csv.gz", "cnefe2022_sp_ruas.csv.gz"];

async function listarBuckets() {
  const { data, error } = await db.storage.listBuckets();
  if (error) return `(não consegui listar os buckets: ${error.message})`;
  return `Buckets existentes: ${(data ?? []).map((b) => b.name).join(", ") || "nenhum"}.`;
}

/** Procura os dois arquivos de ruas em todos os buckets (ou só no informado), até 4 níveis de pasta. */
async function procurarCnefe(soBucket?: string): Promise<{ bucket: string; caminhos: string[] } | null> {
  const { data: buckets, error } = await db.storage.listBuckets();
  if (error) throw new Error(`listBuckets: ${error.message}`);
  for (const b of (buckets ?? []).filter((x) => !soBucket || x.name === soBucket)) {
    const achados = new Map<string, string>();
    const visitar = async (pasta: string, nivel: number) => {
      for (let de = 0; ; de += 100) {
        const { data } = await db.storage.from(b.name).list(pasta, { limit: 100, offset: de });
        if (!data?.length) break;
        for (const o of data) {
          const caminho = pasta ? `${pasta}/${o.name}` : o.name;
          if (o.id === null) {
            if (nivel < 4) await visitar(caminho, nivel + 1);
          } else if (NOMES_CNEFE.includes(o.name) && !achados.has(o.name)) achados.set(o.name, caminho);
        }
        if (data.length < 100) break;
      }
    };
    await visitar("", 0);
    if (achados.size === NOMES_CNEFE.length) {
      const caminhos = NOMES_CNEFE.map((n) => achados.get(n)!);
      console.log(`  achados no bucket "${b.name}": ${caminhos.join(", ")}`);
      return { bucket: b.name, caminhos };
    }
  }
  return null;
}

async function lerFaixas(): Promise<FaixaPolitica[]> {
  const { data: politicas, error } = await db.from("tabela_frete").select("id, vtex_id, uf, dia_semana, ativa");
  if (error) throw new Error(`tabela_frete: ${error.message}`);
  const ativas = new Map((politicas ?? []).filter((p) => p.ativa).map((p) => [p.id as number, p]));
  if (!ativas.size) throw new Error("Nenhuma política ativa em tabela_frete. Rode o seed das tabelas de frete antes.");
  const faixas: FaixaPolitica[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error: e } = await db
      .from("tabela_frete_faixa_cep")
      .select("tabela_frete_id, cep_inicio, cep_fim")
      .order("id")
      .range(de, de + 999);
    if (e) throw new Error(`tabela_frete_faixa_cep: ${e.message}`);
    for (const f of data ?? []) {
      const p = ativas.get(f.tabela_frete_id as number);
      if (p) faixas.push({ uf: p.uf as string, dia: p.dia_semana as number, inicio: Number(f.cep_inicio), fim: Number(f.cep_fim) });
    }
    if (!data || data.length < 1000) break;
  }
  console.log(`  ${ativas.size} políticas ativas, ${faixas.length.toLocaleString("pt-BR")} faixas`);
  return faixas;
}

async function inserir(tabela: string, linhas: object[]) {
  for (let i = 0; i < linhas.length; i += LOTE) {
    const { error } = await db.from(tabela).insert(linhas.slice(i, i + LOTE));
    if (error) throw new Error(`${tabela} (linhas ${i + 1}–${i + LOTE}): ${error.message}`);
    process.stdout.write(`\r  ${tabela}: ${Math.min(i + LOTE, linhas.length).toLocaleString("pt-BR")} / ${linhas.length.toLocaleString("pt-BR")}`);
  }
  process.stdout.write("\n");
}

async function main() {
  console.log("1. CNEFE");
  const linhas = await lerCnefe();
  console.log("2. Tabelas de frete (banco)");
  const faixas = await lerFaixas();
  console.log("3. Gerando o território");
  const t = gerarTerritorio(linhas, faixas);
  const r = t.resumo;
  console.log(`  ${r.ceps.toLocaleString("pt-BR")} CEPs (ruas), ${r.cepsComEntrega.toLocaleString("pt-BR")} com entrega; ${r.cepsMaisDeUmLogradouro.toLocaleString("pt-BR")} CEPs com mais de um logradouro`);
  for (const [uf, x] of Object.entries(r.porUf)) {
    console.log(`  ${uf}: ${x.cidadesAtivas}/${x.cidades} cidades ativas · ${x.bairrosAtivos}/${x.bairros} bairros · ${x.ruasAtivas.toLocaleString("pt-BR")}/${x.ruas.toLocaleString("pt-BR")} ruas`);
  }
  console.log(`  regras: ${r.regras.CIDADE} de cidade, ${r.regras.BAIRRO} de bairro, ${r.regras.RUA} de rua`);
  if (r.slugsRepetidos.length) console.log(`  atenção: bairros com o mesmo endereço na URL: ${r.slugsRepetidos.join(", ")}`);

  if (!confirmar) {
    console.log("\nSimulação: nada foi gravado. Rode de novo com --confirmar para apagar o território atual e gravar este.");
    return;
  }

  console.log("4. Apagando o território atual");
  const limpar = await db.rpc("territorio_limpar_carga");
  if (limpar.error) throw new Error(`territorio_limpar_carga: ${limpar.error.message}`);
  console.log("  ", limpar.data);

  console.log("5. Gravando");
  const vigencia = hojeSP();
  await inserir("estado", t.estados);
  await inserir("cidade", t.cidades);
  await inserir("bairro", t.bairros);
  await inserir("rua", t.ruas);
  await inserir(
    "regra_entrega",
    t.regras.map((g) => ({ id: g.id, nivel: g.nivel, cidade_id: g.cidade_id, bairro_id: g.bairro_id, rua_id: g.rua_id, vigencia_inicio: vigencia })),
  );
  let id = 0;
  await inserir("regra_entrega_dia", t.regras.flatMap((g) => g.dias.map((d) => ({ id: ++id, regra_id: g.id, dia_semana: d }))));

  console.log("6. Finalizando (sequences, assinaturas × ruas, CEP × política)");
  const fim = await db.rpc("territorio_finalizar_carga");
  if (fim.error) throw new Error(`territorio_finalizar_carga: ${fim.error.message}`);
  console.log("  ", fim.data);

  const [sobraFaixas, sobraRuas] = await Promise.all([
    db.from("vw_faixa_vtex_sem_rua").select("vtex_id", { count: "exact", head: true }),
    db.from("vw_rua_sem_entrega_vtex").select("rua_id", { count: "exact", head: true }),
  ]);
  console.log(`  sobras: ${sobraFaixas.count ?? "?"} faixas da VTEX sem rua no cadastro · ${sobraRuas.count ?? "?"} ruas sem entrega na VTEX`);
  console.log("\nPronto. As assinaturas já foram ligadas às ruas novas pelo CEP.");
}

main().catch((e) => {
  console.error("\nFalhou:", e instanceof Error ? e.message : e);
  process.exit(1);
});
