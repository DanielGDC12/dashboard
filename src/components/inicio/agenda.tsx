import type { AgendaDia, CorteDia, ProximoCorte } from "@/lib/inicio/agenda";
import { fmt } from "@/lib/territorio/status";
import { dataCurta } from "@/components/publicacoes/ui";
import { EstadoVazio } from "@/components/painel/estados";
import { CalendarioIcon } from "@/components/publicacoes/icons";
import { KpiCard, KpiNote, KpiNumber } from "@/components/territorio/ui";

/** "hoje" ou "qui, 24/12" */
const dia = (data: string, hoje: string) => (data === hoje ? "hoje" : dataCurta(data));
const lista = (xs: string[]) => new Intl.ListFormat("pt-BR").format(xs);

/** KPI "Próximo corte": até quando um pedido ainda entra e que entregas ele pega. */
export function KpiProximoCorte({ corte, hoje }: { corte: ProximoCorte | null; hoje: string }) {
  const quando = corte ? dia(corte.data, hoje) : "—";
  return (
    <KpiCard label="Próximo corte">
      <KpiNumber>{corte ? `${quando[0].toUpperCase()}${quando.slice(1)}` : quando}</KpiNumber>
      <KpiNote>
        {corte
          ? `pedidos até ${corte.hora} → entrega ${corte.entregas.map((e) => `${dataCurta(e.data)} (${lista(e.ufs)})`).join(" e ")}`
          : "nenhuma política de envio ativa"}
      </KpiNote>
    </KpiCard>
  );
}

function Corte({ c, hoje, comUf }: { c: CorteDia; hoje: string; comUf: boolean }) {
  return (
    <span className="block whitespace-nowrap">
      {comUf && <span className="text-texto-secundario">{lista(c.ufs)}: </span>}
      {c.fechado ? (
        <span className="text-texto-secundario">
          fechou {dia(c.data, hoje)} {c.hora}
        </span>
      ) : (
        <span className="font-semibold text-verde">
          aberto até {dia(c.data, hoje)} {c.hora}
        </span>
      )}
    </span>
  );
}

const TH = "h-[34px] bg-cinza px-3 text-[13px] font-bold uppercase leading-4 tracking-[0.3px] text-grafite first:rounded-l-[17px] first:pl-[18px] last:rounded-r-[17px]";
const TD = "h-[52px] border-b border-[#EFEFEF] px-3 py-2 text-[14px] leading-[20.3px] text-grafite first:pl-[18px]";

/** Entregas previstas por data: total em barra, divisão por estado e corte. */
export function AgendaEntregas({ agenda, ufs, hoje }: { agenda: AgendaDia[]; ufs: string[]; hoje: string }) {
  if (!agenda.length) {
    return (
      <EstadoVazio icone={<CalendarioIcon className="size-7" />} titulo="Nenhuma entrega prevista">
        Também não há política de envio ativa na VTEX.
      </EstadoVazio>
    );
  }
  const maior = Math.max(1, ...agenda.map((d) => d.total));
  return (
    <div className="-mx-5 overflow-x-auto px-5">
      <table className="w-full min-w-[600px] border-separate border-spacing-0 text-left">
        <thead>
          <tr>
            <th scope="col" className={TH}>
              Entrega
            </th>
            <th scope="col" className={`${TH} w-[34%]`}>
              Total
            </th>
            {ufs.map((uf) => (
              <th key={uf} scope="col" className={`${TH} text-right`}>
                {uf}
              </th>
            ))}
            <th scope="col" className={TH}>
              Corte do pedido
            </th>
          </tr>
        </thead>
        <tbody>
          {agenda.map((d) => (
            <tr key={d.data}>
              <th scope="row" className={`${TD} whitespace-nowrap font-semibold`}>
                {d.data === hoje ? `Hoje, ${d.data.slice(8, 10)}/${d.data.slice(5, 7)}` : <span className="inline-block first-letter:uppercase">{dataCurta(d.data)}</span>}
              </th>
              <td className={TD}>
                <span className="flex items-center gap-2.5">
                  <span aria-hidden className="h-3 min-w-0 flex-1">
                    {d.total > 0 && (
                      <span className="block h-full min-w-[3px] rounded-r-[4px] bg-verde" style={{ width: `${(d.total / maior) * 100}%` }} />
                    )}
                  </span>
                  <strong className="w-12 shrink-0 text-right font-bold tabular-nums">{fmt(d.total)}</strong>
                </span>
              </td>
              {ufs.map((uf) => (
                <td key={uf} className={`${TD} text-right tabular-nums ${d.porUf[uf] ? "" : "!text-[#9A9A9A]"}`}>
                  {fmt(d.porUf[uf] ?? 0)}
                </td>
              ))}
              <td className={TD}>
                {d.feriado && (
                  <span className="block font-semibold text-atencao-texto">
                    Feriado: {d.feriado}
                    {d.cortes.length || d.total ? "" : " (sem entrega)"}
                  </span>
                )}
                {d.cortes.map((c) => (
                  <Corte key={`${c.data}${c.hora}`} c={c} hoje={hoje} comUf={ufs.length > 1 && c.ufs.length < ufs.length} />
                ))}
                {d.semPolitica.length > 0 && (
                  <span className="block text-atencao-texto">{lista(d.semPolitica)}: sem política de envio nesse dia</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
