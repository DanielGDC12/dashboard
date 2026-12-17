import Link from "next/link";

export default function TerritorioNotFound() {
  return (
    <main className="w-full px-5 py-8 lg:px-8">
      <h1 className="text-[32px] font-bold tracking-[-0.3px]">Área não encontrada</h1>
      <p className="mt-1 text-[15px] text-texto-secundario">Esse estado, cidade ou bairro não está cadastrado no painel.</p>
      <Link href="/" className="mt-4 inline-block text-[14px] font-semibold text-verde underline underline-offset-2">
        Voltar para o Brasil
      </Link>
    </main>
  );
}
