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

export function AvisoTag({ card }: { card: Pick<PublicacaoCard, "assinaturas" | "avisados"> }) {
  if (card.assinaturas === 0) return <Tag tom="outline" alto>Sem impacto</Tag>;
  if (card.avisados === true) return <Tag tom="verde" alto>Avisados ✓</Tag>;
  if (card.avisados === false) return <Tag tom="atencao" alto>Aviso pendente</Tag>;
  return null;
}
