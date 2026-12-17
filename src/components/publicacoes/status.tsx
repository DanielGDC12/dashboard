import type { PublicacaoCard, RegiaoStatus, StatusPub } from "@/lib/publicacoes/data";
import { DOT, StatusBadge, StatusPubBadge, Tag } from "./ui";

/** Etiquetas de status de uma versão, com falha por região (Figma 06/07). */
export function BadgesVersao({ status, regioes }: { status: StatusPub; regioes: RegiaoStatus[] }) {
  if (status === "ERRO") {
    const falhou = regioes.filter((r) => r.status === "falhou").map((r) => r.cidade);
    const ok = regioes.filter((r) => r.status === "publicada").map((r) => r.cidade);
    return (
      <>
        <StatusBadge dot={DOT.erro}>{falhou.length ? `Falhou · ${falhou.join(", ")}` : "Falhou"}</StatusBadge>
        {ok.map((c) => (
          <StatusBadge key={c} dot={DOT.verde}>
            {c} publicada
          </StatusBadge>
        ))}
      </>
    );
  }
  return <StatusPubBadge status={status} />;
}

/** Quantas assinaturas a versão impacta (só informativo: o painel não altera assinaturas). */
export function ImpactoAssinaturasTag({ card }: { card: Pick<PublicacaoCard, "assinaturas"> }) {
  if (card.assinaturas == null) return null;
  if (card.assinaturas === 0) return <Tag tom="outline" alto>Sem impacto</Tag>;
  return (
    <Tag tom="atencao" alto>
      {card.assinaturas.toLocaleString("pt-BR")} {card.assinaturas === 1 ? "assinatura impactada" : "assinaturas impactadas"}
    </Tag>
  );
}
