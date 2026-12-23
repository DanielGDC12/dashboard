import Link from "next/link";
import { getConferencia, type Conferencia, type RuaDivergente, type Versao } from "@/lib/publicacoes/data";
import { DIVERGENCIA_TEXTO, totalDivergencias } from "@/lib/territorio/comparacao";
import { formatCep, fmt, plural } from "@/lib/territorio/status";
import { MapaIcon } from "./icons";
import { AtualizarSozinha, ConsultarVtexButton } from "./versao-acoes";
import { Card, Tag, ddMM, listaDias, quando } from "./ui";

/*
 * Conferência Painel × VTEX no detalhe da versão (Fase 4.2): os dias que valem
 * hoje nas ruas da versão são os mesmos das tabelas de frete da VTEX? Depois do
 * resultado da IOTA o painel consulta na VTEX os CEPs da versão (Fase 4.3); até lá,
 * ou se a consulta falhar, o cartão diz que a cópia é anterior à versão.
 */

const TITULO = "Conferência com a VTEX";

export function ConferenciaVtexCarregando() {
  return (
    <Card id="conferencia-vtex" titulo={TITULO} icone={<MapaIcon />}>
      <div className="h-16 animate-pulse rounded-[8px] bg-fundo-bloco" />
    </Card>
  );
}

export async function ConferenciaVtex({ v, podeConsultar }: { v: Versao; podeConsultar: boolean }) {
  if (!v.aplicadaEm)
    return (
      <Moldura>
        <Texto>
          {v.publicacao.status === "ENVIADO"
            ? "A comparação dos dias de entrega aparece aqui depois que o Iota.Hub devolver o resultado."
            : "Nada desta versão foi aplicado, então não há o que conferir na VTEX."}
        </Texto>
      </Moldura>
    );

  const c = await getConferencia(v);
  if (!c)
    return (
      <Moldura>
        <Texto>Não foi possível comparar com a VTEX agora. Recarregue a página para tentar de novo.</Texto>
      </Moldura>
    );
  if (c.situacao === "VIGENCIA_FUTURA")
    return (
      <Moldura>
        <Texto>Os dias novos passam a valer em {ddMM(v.vigencia)}. A comparação com a VTEX aparece aqui a partir dessa data.</Texto>
      </Moldura>
    );

  if (c.leitura?.status === "EM_ANDAMENTO")
    return (
      <Moldura acao={<Tag tom="outline">consultando</Tag>}>
        <Texto>
          Consultando na VTEX os CEPs das áreas desta versão. Em áreas grandes, isso pode levar alguns minutos. O resultado aparece aqui sozinho.
        </Texto>
        <AtualizarSozinha />
      </Moldura>
    );

  const n = totalDivergencias(c.totais);
  const falhou = c.leitura?.status === "FALHA" || c.leitura?.status === "PARADA";
  const grande = c.leitura?.status === "GRANDE_DEMAIS";
  const consultar = podeConsultar && !grande && <ConsultarVtexButton publicacaoId={v.publicacao.id} denovo={!!c.leitura} />;
  if (c.situacao === "TABELAS_ANTIGAS")
    return (
      <Moldura acao={<Tag tom="atencao">a conferir</Tag>}>
        <p className="rounded-[6px] border border-[#EADFA3] bg-atencao-claro px-4 py-[13px] text-[13px] leading-[18.9px] text-grafite">
          {grande
            ? "A área desta versão é grande demais para consultar na VTEX CEP por CEP. Para conferir, exporte e importe as tabelas de frete."
            : falhou
              ? `A consulta à VTEX não terminou: ${c.leitura?.erro ?? "ela parou de responder."} Os dados de frete do painel não mudaram.`
              : "Os CEPs desta versão ainda não foram consultados na VTEX."}
          {c.tabelasEm && ` Os dados que o painel tem são de antes desta versão (${quando(c.tabelasEm)}).`}
          {n > 0 && ` Com eles, ${plural(n, "rua aparece diferente", "ruas aparecem diferentes")}, o que é esperado até a nova consulta.`}
        </p>
        {consultar}
      </Moldura>
    );

  return (
    <Moldura acao={n ? <Tag tom="atencao">{fmt(n)}</Tag> : <Tag tom="verde">tudo igual</Tag>}>
      <Texto>
        {n === 0
          ? `${c.total === 1 ? "A rua das áreas desta versão tem" : `As ${fmt(c.total)} ruas das áreas desta versão têm`} os mesmos dias de entrega no painel e na VTEX.`
          : `${fmt(n)} de ${plural(c.total, "rua", "ruas")} das áreas desta versão ${n === 1 ? "diverge" : "divergem"} da VTEX: ${resumo(c)}.`}{" "}
        Dados da VTEX: {quando(c.tabelasEm).toLowerCase()}.
      </Texto>
      {falhou && (
        <p className="mt-2 text-[13px] leading-[18.9px] text-atencao-texto">
          A última consulta à VTEX não terminou: {c.leitura?.erro ?? "ela parou de responder."}
        </p>
      )}
      {n > 0 && <Tabela ruas={c.ruas} />}
      {n > c.ruas.length && (
        <p className="mt-3 text-[13px] leading-[18.9px] text-texto-secundario">
          Mostrando {fmt(c.ruas.length)} de {fmt(n)}. As demais estão marcadas em amarelo no Território.
        </p>
      )}
      {consultar}
    </Moldura>
  );
}

function resumo({ totais: t }: Conferencia) {
  return [
    t.dias > 0 && `${fmt(t.dias)} com dias diferentes`,
    t.semVtex > 0 && `${plural(t.semVtex, "liberada", "liberadas")} sem entrega na VTEX`,
    t.comVtex > 0 && `${plural(t.comVtex, "fechada", "fechadas")} com entrega na VTEX`,
  ]
    .filter(Boolean)
    .join(", ");
}

function Moldura({ acao, children }: { acao?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card id="conferencia-vtex" titulo={TITULO} icone={<MapaIcon />} acao={acao}>
      {children}
    </Card>
  );
}

function Texto({ children }: { children: React.ReactNode }) {
  return <p className="text-[14px] leading-[20.3px] text-texto-secundario">{children}</p>;
}

function Tabela({ ruas }: { ruas: RuaDivergente[] }) {
  return (
    <div className="-mx-6 mt-4 overflow-x-auto px-6">
      <table className="w-full min-w-[620px] border-separate border-spacing-0 text-left">
        <thead>
          <tr>
            {["CEP", "Rua · Bairro", "Painel", "VTEX"].map((c) => (
              <th
                key={c}
                scope="col"
                className="h-[34px] bg-cinza px-3 text-[13px] font-bold uppercase leading-4 tracking-[0.3px] text-grafite first:rounded-l-[17px] first:pl-[18px] last:rounded-r-[17px]"
              >
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ruas.map((r) => (
            <tr key={r.id}>
              <td className="h-[65px] border-b border-[#EFEFEF] pl-[18px] pr-3 font-mono text-[12.5px] font-medium text-grafite">
                {formatCep(r.cep)}
              </td>
              <td className="border-b border-[#EFEFEF] px-3 text-[14px] leading-[20.3px]">
                <Link href={r.href} className="font-bold text-grafite hover:underline focus-visible:outline-2 focus-visible:outline-verde">
                  {r.logradouro}
                </Link>
                <p className="text-texto-secundario">
                  {r.bairro} · {r.cidade}
                </p>
              </td>
              <td className="border-b border-[#EFEFEF] px-3 text-[14px] leading-[20.3px] text-grafite">
                {r.liberada ? listaDias(r.dias) : "Fechada"}
              </td>
              <td className="border-b border-[#EFEFEF] px-3 text-[14px] leading-[20.3px] text-grafite">
                <strong className="font-bold">{r.vtexDias.length ? listaDias(r.vtexDias) : "Sem entrega"}</strong>
                <p className="text-[13px] text-atencao-texto">{DIVERGENCIA_TEXTO[r.divergencia]}</p>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
