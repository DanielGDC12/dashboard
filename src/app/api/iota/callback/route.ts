import { after, NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { dispararLeitura } from "@/lib/frete/disparar-leitura";
import { vigenciaEfetiva } from "@/lib/iota/dados";
import { callbackSchema, resultadoPorItem, resumoErros, tentativaDaChave, tokenConfere } from "@/lib/iota/callback";

/*
 * Fase 3.4 · resultado da IOTA (contrato v2). A IOTA chama esta rota depois de
 * aplicar o POST /freight na VTEX, com o header X-Callback-Token = IOTA_CALLBACK_TOKEN.
 *
 *  - O callback fica no histórico (publicacao_envio, endpoint 'callback').
 *  - REAL, tentativa atual: aplicar_resultado_publicacao leva os itens SUCESSO ao
 *    cadastro (status / regra_entrega com a vigência enviada), marca os ERRO e
 *    fecha a publicação em SUCESSO ou ERRO (parcial = ERRO, com "Corrigir e reenviar").
 *    Depois da resposta, lê na VTEX os CEPs da versão para a conferência (se já valem;
 *    senão, a rotina diária lê quando a vigência chegar).
 *  - SIMULACAO: só registra; a publicação volta para REVISAO (se não houver outra).
 *  - Callback de tentativa antiga: só registra.
 * Repetir o mesmo callback não reaplica nada (a função ignora itens já SUCESSO).
 */

export async function POST(request: NextRequest) {
  if (!tokenConfere(request.headers.get("x-callback-token"), process.env.IOTA_CALLBACK_TOKEN)) {
    return NextResponse.json({ message: "Não autorizado." }, { status: 401 });
  }

  let corpo: unknown;
  try {
    corpo = await request.json();
  } catch {
    return NextResponse.json({ message: "Corpo não é JSON." }, { status: 400 });
  }
  const parsed = callbackSchema.safeParse(corpo);
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    return NextResponse.json({ message: `Callback inválido: ${i?.path.join(".")} ${i?.message}` }, { status: 400 });
  }
  const cb = parsed.data;
  const publicacaoId = Number(cb.publicacao_id);
  const tentativa = tentativaDaChave(cb.chave_idempotencia);
  if (tentativa == null) return NextResponse.json({ message: "chave_idempotencia desconhecida." }, { status: 400 });

  const supabase = createAdminClient();
  const [{ data: pub, error: errPub }, { data: envio, error: errEnvio }] = await Promise.all([
    supabase.from("publicacao").select("id, status").eq("id", publicacaoId).maybeSingle(),
    supabase
      .from("publicacao_envio")
      .select("tentativa, chave:request_payload->publicacao->>chave_idempotencia, hash:request_payload->publicacao->>hash, vigencia:request_payload->publicacao->vigencia->>aplicar_a_partir_de")
      .eq("publicacao_id", publicacaoId)
      .eq("endpoint", "freight")
      .order("tentativa", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (errPub || errEnvio) return NextResponse.json({ message: (errPub ?? errEnvio)!.message }, { status: 500 });
  if (!pub || !envio) return NextResponse.json({ message: `Publicação ${cb.publicacao_id} não encontrada ou nunca enviada.` }, { status: 404 });

  // Hash único da publicação: se veio, tem de ser o que enviamos para esta versão.
  if (cb.hash && envio.hash && cb.hash !== envio.hash) {
    return NextResponse.json({ message: "hash não confere com a publicação enviada." }, { status: 409 });
  }
  const atual = envio.chave === cb.chave_idempotencia;
  const erroItens = resumoErros(cb);

  // Histórico: uma linha por tentativa; um callback repetido sobrescreve a anterior.
  const { error: errLog } = await supabase.from("publicacao_envio").upsert(
    {
      publicacao_id: publicacaoId,
      tentativa,
      endpoint: "callback",
      lote_pagina: 0,
      request_payload: cb,
      http_status: 200,
      response_body: { message: `${cb.modo === "SIMULACAO" ? "simulação" : "resultado"} ${cb.status}`, protocolo: cb.protocolo ?? undefined },
      erro: erroItens,
      duracao_ms: null,
    },
    { onConflict: "publicacao_id,tentativa,endpoint,lote_pagina" },
  );
  if (errLog) console.error("[iota callback] registrar", errLog.message);

  if (!atual) {
    return NextResponse.json({ message: "Registrado. Tentativa antiga: nada aplicado." });
  }

  if (cb.modo === "SIMULACAO") {
    if (pub.status === "ENVIADO") {
      const { data: outra } = await supabase.from("publicacao").select("id").eq("status", "REVISAO").neq("id", publicacaoId).limit(1).maybeSingle();
      if (!outra) await supabase.from("publicacao").update({ status: "REVISAO", publicado_em: null }).eq("id", publicacaoId);
    }
    return NextResponse.json({ message: "Simulação registrada." });
  }

  const { data: resultado, error } = await supabase.rpc("aplicar_resultado_publicacao", {
    p_publicacao_id: publicacaoId,
    p_itens: resultadoPorItem(cb),
    p_vigencia: vigenciaEfetiva(envio.vigencia as string | null),
  });
  if (error) {
    console.error("[iota callback] aplicar", error.message);
    return NextResponse.json({ message: `Falha ao aplicar o resultado: ${error.message}` }, { status: 500 });
  }
  if ((resultado as { status?: string } | null)?.status === "SUCESSO" && cb.concluido_em) {
    await supabase.from("publicacao").update({ publicado_em: cb.concluido_em }).eq("id", publicacaoId);
  }
  const origem = request.nextUrl.origin;
  after(async () => {
    const r = await dispararLeitura(publicacaoId, origem);
    if (!r.ok) console.info("[iota callback] leitura da VTEX", publicacaoId, r.motivo);
  });
  return NextResponse.json({ message: "Resultado aplicado.", resultado });
}
