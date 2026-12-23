import { EstadoVazio } from "@/components/painel/estados";
import { MapaIcon } from "@/components/publicacoes/icons";
import { PillLink } from "@/components/territorio/ui";

export default function TerritorioNotFound() {
  return (
    <main className="w-full px-5 pb-12 pt-6 lg:px-8 lg:pt-8">
      <EstadoVazio
        moldura
        nivelTitulo="h1"
        icone={<MapaIcon className="size-7" />}
        titulo="Área não encontrada"
        acoes={
          <PillLink href="/" variant="destaque">
            Voltar para o Brasil
          </PillLink>
        }
      >
        Esse estado, cidade ou bairro não está cadastrado no painel.
      </EstadoVazio>
    </main>
  );
}
