import Link from "next/link";
import type { Situacao } from "@/lib/assinaturas/area";
import type { Regiao } from "@/lib/assinaturas/consulta";
import type { Frequencia } from "@/lib/assinaturas/projecao";
import { diaCurto } from "@/lib/territorio/status";
import { Tag } from "@/components/publicacoes/ui";

/* Peças da aba Assinaturas. Só dados não pessoais (ver lib/assinaturas/consulta.ts). */

export const SITUACAO: Record<Situacao, { label: string; tom: Parameters<typeof Tag>[0]["tom"]; ajuda: string }> = {
  LIBERADA: { label: "Liberada", tom: "verde", ajuda: "Rua liberada e o dia da assinatura está entre os dias da rua" },
  DIA_FORA: { label: "Dia fora da regra", tom: "atencao", ajuda: "Rua liberada, mas o dia da assinatura não é um dos dias da rua" },
  FECHADA: { label: "Rua fechada", tom: "erro", ajuda: "A rua está fechada no painel" },
  FORA_DO_CADASTRO: { label: "Fora do cadastro", tom: "erro", ajuda: "O CEP não é de nenhuma rua do cadastro" },
  CEP_AMBIGUO: { label: "CEP ambíguo", tom: "atencao", ajuda: "O CEP é de mais de uma rua, com regras diferentes" },
  SEM_CEP: { label: "Sem CEP", tom: "outline", ajuda: "O endereço da assinatura não tem CEP válido na VTEX" },
  RETIRADA: { label: "Retirada", tom: "outline", ajuda: "Entrega em ponto de retirada" },
};

export function SituacaoTag({ situacao }: { situacao: Situacao }) {
  const s = SITUACAO[situacao];
  return (
    <span title={s.ajuda}>
      <Tag tom={s.tom}>{s.label}</Tag>
    </span>
  );
}

const FREQ: Record<Frequencia, string> = { SEMANAL: "Semanal", QUINZENAL: "Quinzenal", MENSAL: "Mensal", OUTRA: "Outro plano" };
export const frequenciaLabel = (f: Frequencia) => FREQ[f];

export function DiaEntrega({ dia }: { dia: number | null }) {
  return dia ? <span className="font-semibold text-grafite">{diaCurto(dia)}</span> : <span className="text-texto-secundario">—</span>;
}

const dataCurta = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });

export function ProximaEntrega({ data, pula }: { data: string | null; pula: boolean }) {
  if (!data) return <span className="text-texto-secundario">—</span>;
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <span className={pula ? "text-texto-secundario line-through" : ""}>{dataCurta.format(new Date(`${data}T12:00:00Z`)).replace(".", "")}</span>
      {pula && (
        <span title="O cliente pulou o próximo ciclo">
          <Tag tom="limao">Pula</Tag>
        </span>
      )}
    </span>
  );
}

export function RegiaoCell({ regiao, retirada }: { regiao: Regiao; retirada: boolean }) {
  if (retirada) return <span className="text-texto-secundario">Ponto de retirada</span>;
  if (!regiao) return <span className="text-texto-secundario">—</span>;
  if (regiao.tipo === "BAIRRO") {
    return (
      <div className="min-w-0">
        <Link href={regiao.href} className="font-semibold text-grafite underline-offset-2 hover:underline">
          {regiao.bairro}
        </Link>
        <p className="text-[13px] leading-[18.9px] text-texto-secundario">
          {regiao.cidade}/{regiao.uf}
        </p>
      </div>
    );
  }
  if (regiao.tipo === "FAIXA") {
    return (
      <div className="min-w-0" title="Faixa de CEP das tabelas de frete da VTEX">
        <p className="font-mono text-[13px] text-grafite">
          {regiao.inicio} a {regiao.fim}
        </p>
        <p className="text-[13px] leading-[18.9px] text-texto-secundario">{regiao.municipio ?? "Faixa de CEP da VTEX"}</p>
      </div>
    );
  }
  return (
    <div className="min-w-0">
      <p className="text-grafite">{regiao.municipio}</p>
      <p className="text-[13px] leading-[18.9px] text-texto-secundario">Sem faixa de frete na VTEX</p>
    </div>
  );
}
