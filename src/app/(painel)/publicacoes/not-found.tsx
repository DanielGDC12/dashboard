import { EstadoVazio } from "@/components/painel/estados";
import { PillLink } from "@/components/territorio/ui";

export default function VersaoNotFound() {
  return (
    <main className="w-full px-5 pb-12 pt-6 lg:px-8 lg:pt-8">
      <EstadoVazio
        moldura
        nivelTitulo="h1"
        titulo="Versão não encontrada"
        acoes={
          <PillLink href="/publicacoes" variant="destaque">
            Ver publicações
          </PillLink>
        }
      >
        Esse número não é de nenhuma versão do painel. Ela pode ter sido um rascunho que foi desfeito.
      </EstadoVazio>
    </main>
  );
}
