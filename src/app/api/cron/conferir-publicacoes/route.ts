import { after, NextResponse, type NextRequest } from "next/server";
import { chamarRotaDeLeitura } from "@/lib/frete/disparar-leitura";
import { abrirLeitura, executarLeitura, publicacoesPendentes } from "@/lib/frete/leitura-publicacao";

/*
 * Lê na VTEX os CEPs das versões publicadas e atualiza a cópia das faixas
 * (src/lib/frete/leitura-publicacao.ts). Só com o CRON_SECRET.
 *
 *  - Sem parâmetros (cron diário da Vercel): versões que ainda não foram conferidas,
 *    como as que só passaram a valer hoje e as que falharam.
 *  - ?ids=45,46: essas versões. &continuar=1: a primeira já está aberta (callback da
 *    IOTA, botão "Consultar a VTEX" ou etapa anterior).
 * Responde 202 e trabalha em segundo plano; o que não couber vai para outra chamada.
 */

export const maxDuration = 300;
const ETAPA_MS = 240_000;

export async function GET(request: NextRequest) {
  const comeco = Date.now();
  const segredo = process.env.CRON_SECRET;
  if (!segredo || request.headers.get("authorization") !== `Bearer ${segredo}`) {
    return NextResponse.json({ ok: false, erro: "Não autorizado." }, { status: 401 });
  }

  const pedidos = request.nextUrl.searchParams.get("ids");
  let ids: number[];
  try {
    ids = pedidos == null ? await publicacoesPendentes() : pedidos.split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0);
  } catch (err) {
    console.error("[leitura vtex]", (err as Error).message);
    return NextResponse.json({ ok: false, erro: "Não foi possível listar as versões." }, { status: 500 });
  }
  const primeiraAberta = pedidos != null && request.nextUrl.searchParams.get("continuar") === "1";
  const origem = request.nextUrl.origin;

  after(async () => {
    const prazo = comeco + ETAPA_MS;
    for (let i = 0; i < ids.length; i++) {
      if (Date.now() >= prazo) {
        await chamarRotaDeLeitura(origem, ids.slice(i), false);
        return;
      }
      if (!(i === 0 && primeiraAberta)) {
        const aberta = await abrirLeitura(ids[i], false);
        if (!aberta.ok) {
          console.info("[leitura vtex]", ids[i], aberta.motivo);
          continue;
        }
      }
      if (await executarLeitura(ids[i], prazo)) {
        await chamarRotaDeLeitura(origem, ids.slice(i), true);
        return;
      }
    }
  });

  return NextResponse.json({ ok: true, versoes: ids }, { status: 202 });
}
