import Link from "next/link";
import { getConferencia, type Conferencia, type RuaDivergente, type Versao } from "@/lib/publicacoes/data";
import { DIVERGENCIA_TEXTO, totalDivergencias } from "@/lib/territorio/comparacao";
import { formatCep, fmt, plural } from "@/lib/territorio/status";
import { MapaIcon } from "./icons";
import { Card, Tag, ddMM, listaDias, quando } from "./ui";

/*
 * Conferência Painel × VTEX no detalhe da versão (Fase 4.2): os dias que valem
 * hoje nas ruas da versão são os mesmos das tabelas de frete da VTEX? A cópia das
 * tabelas é importada à mão, então o cartão diz se ela é anterior à versão.
 */

const TITULO = "Conferência com a VTEX";

export function ConferenciaVtexCarregando() {
  return (
    <Card id="conferencia-vtex" titulo={TITULO} icone={<MapaIcon />}>
      <div className="h-16 animate-pulse rounded-[8px] bg-fundo-bloco" />
    </Card>
  );
}

export async function ConferenciaVtex({ v }: { v: Versao }) {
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

  const n = totalDivergencias(c.totais);
  if (c.situacao === "TABELAS_ANTIGAS")
    return (
      <Moldura acao={<Tag tom="atencao">a conferir</Tag>}>
        <p className="rounded-[6px] border border-[#EADFA3] bg-atencao-claro px-4 py-[13px] text-[13px] leading-[18.9px] text-grafite">
          {c.tabelasEm
            ? `As tabelas de frete da VTEX foram importadas no painel antes desta versão (${quando(c.tabelasEm)}).`
            : "As tabelas de frete da VTEX ainda não foram importadas no painel."}{" "}
          Exporte e importe as tabelas de novo para conferir.
          {n > 0 && ` Com as tabelas antigas, ${plural(n, "rua aparece diferente", "ruas aparecem diferentes")}, o que é esperado até a nova importação.`}
        </p>
      </Moldura>
    );

  return (
    <Moldura acao={n ? <Tag tom="atencao">{fmt(n)}</Tag> : <Tag tom="verde">tudo igual</Tag>}>
      <Texto>
        {n === 0
          ? `${c.total === 1 ? "A rua das áreas desta versão tem" : `As ${fmt(c.total)} ruas das áreas desta versão têm`} os mesmos dias de entrega no painel e na VTEX.`
          : `${fmt(n)} de ${plural(c.total, "rua", "ruas")} das áreas desta versão ${n === 1 ? "diverge" : "divergem"} da VTEX: ${resumo(c)}.`}{" "}
        Tabelas importadas: {quando(c.tabelasEm).toLowerCase()}.
      </Texto>
      {n > 0 && <Tabela ruas={c.ruas} />}
      {n > c.ruas.length && (
        <p className="mt-3 text-[13px] leading-[18.9px] text-texto-secundario">
          Mostrando {fmt(c.ruas.length)} de {fmt(n)}. As demais estão marcadas em amarelo no Território.
        </p>
      )}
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
