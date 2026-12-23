import { after, NextResponse, type NextRequest } from "next/server";
import { abrirSincronizacao, executarEtapa, marcarFalha } from "@/lib/assinaturas/sincronizar";
import { sincronizarFeriados } from "@/lib/feriados/sincronizar-feriados";
import { sincronizarPoliticas } from "@/lib/frete/sincronizar-politicas";

/*
 * Cron diário da Vercel (vercel.json, 09:00 UTC = 06:00 em São Paulo; no plano
 * Hobby roda em algum momento dentro dessa hora) → cópia das assinaturas e, na
 * primeira etapa, leitura das políticas de envio (janela e dia de cada
 * tabela_frete). Uma falha nas políticas não para as assinaturas.
 *
 * Responde 202 na hora e roda uma etapa em segundo plano (after) por até
 * ETAPA_MS. Se a cópia não terminou, chama esta mesma rota com ?continuar=<id>.
 * Só com o CRON_SECRET: a Vercel manda "Authorization: Bearer <CRON_SECRET>".
 * Para rodar na mão: Vercel → Settings → Cron Jobs → Run, ou
 *   curl -H "Authorization: Bearer $CRON_SECRET" https://<painel>/api/cron/sincronizar-assinaturas
 */

export const maxDuration = 300;
/** Margem para salvar o andamento e chamar a próxima etapa antes dos 300 s. */
const ETAPA_MS = 240_000;

export async function GET(request: NextRequest) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo || request.headers.get("authorization") !== `Bearer ${segredo}`) {
    return NextResponse.json({ ok: false, erro: "Não autorizado." }, { status: 401 });
  }

  const comeco = Date.now();
  const n = Number.parseInt(request.nextUrl.searchParams.get("continuar") ?? "", 10);
  if (!Number.isFinite(n)) {
    after(async () => {
      try {
        console.info("[politicas] sincronização", JSON.stringify(await sincronizarPoliticas()));
      } catch (err) {
        console.error("[politicas] sincronização", (err as Error).message.slice(0, 500));
      }
    });
    after(async () => {
      try {
        console.info("[feriados] sincronização", JSON.stringify(await sincronizarFeriados()));
      } catch (err) {
        console.error("[feriados] sincronização", (err as Error).message.slice(0, 500));
      }
    });
  }
  const aberta = await abrirSincronizacao({ tipo: "AUTOMATICA", continuar: Number.isFinite(n) ? n : null });
  if (!aberta.ok) return NextResponse.json(aberta, { status: 409 });

  const proxima = new URL(request.nextUrl.pathname, request.nextUrl.origin);
  proxima.searchParams.set("continuar", String(aberta.id));

  after(async () => {
    const etapa = await executarEtapa(aberta.id, comeco + ETAPA_MS);
    if (!etapa.continuar) return;
    try {
      const res = await fetch(proxima, { headers: { authorization: `Bearer ${segredo}` }, cache: "no-store" });
      if (!res.ok) await marcarFalha(aberta.id, `A próxima etapa não começou (HTTP ${res.status}).`);
    } catch (err) {
      await marcarFalha(aberta.id, `A próxima etapa não começou: ${(err as Error).message}`.slice(0, 500));
    }
  });

  return NextResponse.json({ ok: true, sincronizacao: aberta.id }, { status: 202 });
}
