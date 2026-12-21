import { cortesDaArea, freteDaUf, textoPrazo, textoValor, type PoliticaArea } from "@/lib/territorio/frete";
import { fmt } from "@/lib/territorio/status";
import { KpiCard, KpiNote, KpiNumber } from "./ui";

/**
 * Frete, prazo e corte da área (políticas de envio da VTEX). O painel só lê:
 * valor, prazo e janela mudam na VTEX. Corte = fim da janela de envio.
 */
export function FreteCorte({ politicas, uf, dias, apagado }: { politicas: PoliticaArea[]; uf: string; dias: number[]; apagado?: boolean }) {
  const f = freteDaUf(politicas, uf);
  const valor = textoValor(f.valores);
  const prazo = textoPrazo(f.prazos);
  const cortes = cortesDaArea(politicas, uf, dias);
  if (!valor && !cortes.length) return null;
  return (
    <div className={`flex flex-col gap-1 text-[13.5px] leading-[1.45] ${apagado ? "text-desabilitado-texto" : "text-texto-secundario"}`}>
      {valor && (
        <p>
          <span className="font-semibold text-grafite">Frete {valor}</span>
          {prazo && <> · prazo de {prazo} depois da janela de envio</>} · fonte: políticas de envio da VTEX
        </p>
      )}
      {cortes.length > 0 && (
        <p>
          <span className="font-semibold text-grafite">Corte:</span> {cortes.map((c) => c.texto).join(" · ")}
        </p>
      )}
    </div>
  );
}

/** KPI "Dia fora": assinaturas ativas cujo dia não está entre os dias do CEP. */
export function KpiDiaFora({ n }: { n: number }) {
  return (
    <KpiCard label="Dia fora dos dias do CEP" tone={n > 0 ? "atencao" : "default"}>
      <KpiNumber>{fmt(n)}</KpiNumber>
      <KpiNote tone={n > 0 ? "atencao" : "muted"}>
        {n === 1 ? "assinatura ativa com dia de entrega" : "assinaturas ativas com dia de entrega"} fora dos dias da rua
      </KpiNote>
    </KpiCard>
  );
}
