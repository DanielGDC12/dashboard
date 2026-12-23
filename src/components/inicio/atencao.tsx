import type { ReactNode } from "react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { getAtencao, getUltimasPublicacoes, type Atencao, type PublicacaoResumo } from "@/lib/inicio/data";
import { fmt, plural } from "@/lib/territorio/status";
import { SITUACAO } from "@/components/assinaturas/ui";
import { StatusPubBadge, quando } from "@/components/publicacoes/ui";
import { ChevronRightIcon } from "@/components/territorio/icons";

const ITEM = "flex items-center gap-3 border-b border-[#EFEFEF] py-3 last:border-b-0";
const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde";

const Aviso = ({ children }: { children: ReactNode }) => (
  <p className="py-4 text-[14px] leading-[20.3px] text-texto-secundario">{children}</p>
);

/** Assinaturas ativas com problema, políticas com aviso e a saúde da cópia da VTEX. */
export async function AtencaoLista() {
  let a: Atencao;
  try {
    a = await getAtencao();
  } catch (err) {
    unstable_rethrow(err);
    console.error("[inicio] atencao", err);
    return <Aviso>Não foi possível ler os alertas agora. Recarregue a página para tentar de novo.</Aviso>;
  }
  const vazio = !a.situacoes.length && !a.politicas.length && !a.copiaFalhou && !a.copiaAndando?.parada && a.copiaEm && a.feriados.lidos && !a.feriados.erro && !a.feriados.faltam.length;

  return (
    <>
      {vazio && <Aviso>Nada pendente: as assinaturas ativas estão em ruas liberadas e nos dias certos.</Aviso>}
      <ul>
        {a.copiaFalhou && (
          <li className={ITEM}>
            <Texto titulo="A cópia das assinaturas falhou" detalhe={`${quando(a.copiaFalhou.em)} · ${a.copiaFalhou.erro ?? "sem detalhe"}`} />
          </li>
        )}
        {a.copiaAndando?.parada && (
          <li className={ITEM}>
            <Texto
              titulo="A cópia das assinaturas parou no meio"
              detalhe={`Começou ${quando(a.copiaAndando.desde).toLowerCase()}. A próxima rodada do cron continua de onde ela parou.`}
            />
          </li>
        )}
        {(a.feriados.erro || !a.feriados.lidos) && (
          <li className={ITEM}>
            <Texto
              titulo={a.feriados.lidos ? "A leitura dos feriados falhou" : "Feriados da VTEX ainda não lidos"}
              detalhe={`${a.feriados.lidos ? "A previsão usa a última lista lida." : "A previsão ainda não considera feriados."}${a.feriados.erro ? ` ${a.feriados.erro}` : ""}`}
            />
          </li>
        )}
        {a.feriados.faltam.map((f) => (
          <li key={f.data} className={ITEM}>
            <Texto
              titulo={`${f.data.slice(8, 10)}/${f.data.slice(5, 7)} (${f.nome}) não é feriado na VTEX`}
              detalhe="Falta no cadastro de feriados da loja: ela pode prometer entrega nesse dia, e a previsão segue a loja."
            />
          </li>
        ))}
        {a.situacoes.map((s) => (
          <li key={s.situacao} className="border-b border-[#EFEFEF] last:border-b-0">
            <Link
              href={`/assinaturas?situacao=${s.situacao.toLowerCase()}`}
              className={`group flex items-center gap-3 py-3 ${FOCO}`}
              aria-label={`${SITUACAO[s.situacao].label}: ${plural(s.total, "assinatura ativa", "assinaturas ativas")}. Ver lista`}
            >
              <Texto titulo={SITUACAO[s.situacao].label} detalhe={SITUACAO[s.situacao].ajuda} link />
              <strong className="ml-auto shrink-0 text-[18px] font-bold tabular-nums text-atencao-texto">{fmt(s.total)}</strong>
              <ChevronRightIcon className="size-4 shrink-0 text-texto-secundario" />
            </Link>
          </li>
        ))}
        {a.politicas.map((p) => (
          <li key={`${p.uf}-${p.nome}`} className={ITEM}>
            <Texto titulo={`Política ${p.nome} (${p.uf})`} detalhe={p.aviso} />
          </li>
        ))}
      </ul>
      <p className="py-3 text-[13px] leading-[18.9px] text-texto-secundario">
        {a.copiaEm
          ? `Última cópia completa das assinaturas da VTEX: ${quando(a.copiaEm).toLowerCase()}.`
          : "Nenhuma cópia das assinaturas da VTEX terminou ainda: os números podem estar incompletos."}
        {a.copiaAndando && !a.copiaAndando.parada && ` Cópia em andamento desde ${quando(a.copiaAndando.desde).toLowerCase()}.`}
      </p>
    </>
  );
}

function Texto({ titulo, detalhe, link }: { titulo: string; detalhe: string; link?: boolean }) {
  return (
    <span className="min-w-0">
      <span className={`block text-[15px] font-semibold leading-[21.8px] text-grafite ${link ? "underline-offset-2 group-hover:underline" : ""}`}>{titulo}</span>
      <span className="block text-[13px] leading-[18.9px] text-texto-secundario">{detalhe}</span>
    </span>
  );
}

export async function UltimasPublicacoes() {
  let pubs: PublicacaoResumo[];
  try {
    pubs = await getUltimasPublicacoes();
  } catch (err) {
    unstable_rethrow(err);
    console.error("[inicio] publicacoes", err);
    return <Aviso>Não foi possível ler as publicações agora. Recarregue a página para tentar de novo.</Aviso>;
  }
  if (!pubs.length) return <Aviso>Nenhuma versão criada ainda. Edite os dias de uma área para começar um rascunho.</Aviso>;
  return (
    <ul>
      {pubs.map((p) => (
        <li key={p.id} className={`${ITEM} flex-wrap`}>
          <Link
            href={p.status === "REVISAO" ? "/publicacoes/revisao" : `/publicacoes/${p.id}`}
            className={`text-[15px] font-semibold text-verde underline underline-offset-2 hover:decoration-2 ${FOCO}`}
          >
            v{p.id}
          </Link>
          <span className="text-[14px] text-grafite">
            {p.tipo === "CORRECAO" ? "Correção · " : ""}
            {plural(p.totalItens, "alteração", "alterações")}
          </span>
          <span className="text-[13px] text-texto-secundario">{quando(p.em)}</span>
          <span className="ml-auto">
            <StatusPubBadge status={p.status} />
          </span>
        </li>
      ))}
    </ul>
  );
}

export function ListaSkeleton({ linhas = 3 }: { linhas?: number }) {
  return (
    <div aria-busy aria-label="Carregando" className="flex animate-pulse flex-col gap-3 pb-4">
      {Array.from({ length: linhas }, (_, i) => (
        <div key={i} className="h-11 rounded-[6px] bg-cinza/70" />
      ))}
    </div>
  );
}
