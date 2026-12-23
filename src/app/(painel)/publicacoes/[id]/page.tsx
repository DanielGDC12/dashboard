import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/dal";
import { pode } from "@/lib/auth/permissoes";
import { getVersao, type FiltroVersao, type ItemView, type Versao } from "@/lib/publicacoes/data";
import { fmt, formatCep, plural } from "@/lib/territorio/status";
import { CarregandoTela } from "@/components/painel/carregando";
import { EstadoVazio } from "@/components/painel/estados";
import { EmBreveButton } from "@/components/territorio/ui";
import {
  CheckPassoIcon,
  DiferencasIcon,
  GerenciarIcon,
  MapaIcon,
  PinoIcon,
  RelogioIcon,
  TerminalIcon,
  XPassoIcon,
} from "@/components/publicacoes/icons";
import { BadgesVersao } from "@/components/publicacoes/status";
import { ConferenciaVtex, ConferenciaVtexCarregando } from "@/components/publicacoes/conferencia-vtex";
import { CorrigirButton, ReprocessarButton } from "@/components/publicacoes/versao-acoes";
import { Card, ChipLink, DOT, StatusBadge, Tag, VoltarLink, hora, listaDias, quando } from "@/components/publicacoes/ui";

/**
 * Figma "07 · Versão v43 — Falha" (2868:2770), usado para qualquer versão já
 * enviada: diferenças, status por região, linha do tempo e log do Iota.Hub.
 */
export default function VersaoPage({ params, searchParams }: PageProps<"/publicacoes/[id]">) {
  return (
    <main className="flex w-full flex-col gap-[22px] px-5 pb-12 pt-6 lg:px-8 lg:pt-8">
      <VoltarLink href="/publicacoes">Voltar para publicações</VoltarLink>
      <Suspense
        fallback={
          <CarregandoTela rotulo="Carregando versão">
            <div className="h-[600px] animate-pulse rounded-[10px] bg-fundo-bloco" />
          </CarregandoTela>
        }
      >
        <Detalhe params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const FILTROS: FiltroVersao[] = ["tudo", "areas", "dias", "erro"];

async function Detalhe({
  params,
  searchParams,
}: {
  params: PageProps<"/publicacoes/[id]">["params"];
  searchParams: PageProps<"/publicacoes/[id]">["searchParams"];
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) notFound();
  const [user, v] = await Promise.all([requireUser(), getVersao(n)]);
  if (!v) notFound();
  if (v.publicacao.status === "REVISAO") redirect("/publicacoes/revisao");

  const f = typeof sp.f === "string" && FILTROS.includes(sp.f as FiltroVersao) ? (sp.f as FiltroVersao) : "tudo";
  const { publicacao: p } = v;
  const podeEditar = pode(user, "editar");
  const podePublicar = pode(user, "publicar");
  const itensErro = v.itens.filter((i) => i.statusItem === "ERRO");

  return (
    <>
      <div className="border-b border-cinza pb-[18px]">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[32px] font-bold leading-10 tracking-[-0.3px] text-grafite">Versão v{p.id}</h1>
          <span className="flex flex-wrap gap-1.5">
            <BadgesVersao status={p.status} regioes={v.regioes} />
          </span>
        </div>
        <p className="mt-[7px] text-[14px] leading-[20.3px] text-texto-secundario">
          {v.enviadaEm ? `Enviada ${quando(v.enviadaEm).replace(/^Hoje/, "hoje às").replace(/^Ontem/, "ontem às")} por ${v.publicadoPor.nome}` : `Criada por ${v.autor.nome}`}
          {" · "}
          {plural(v.itens.length, "alteração", "alterações")}
          {v.analise ? ` · ${plural(v.analise.qtd_assinaturas, "assinatura", "assinaturas")}` : ""}
          {v.motivo ? ` · motivo: “${v.motivo}”` : ""}
          {p.tipo === "CORRECAO" && p.publicacao_origem_id ? (
            <>
              {" · "}
              <Link href={`/publicacoes/${p.publicacao_origem_id}`} className="underline">
                correção da v{p.publicacao_origem_id}
              </Link>
            </>
          ) : null}
        </p>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(320px,407px)]">
        <div className="flex min-w-0 flex-col gap-[22px]">
          <Diferencas v={v} filtro={f} />
          {itensErro.length > 0 && <CepsComErro itens={itensErro} erro={v.erro} />}
          <Suspense fallback={<ConferenciaVtexCarregando />}>
            <ConferenciaVtex v={v} podeConsultar={podeEditar} />
          </Suspense>
          <LogTecnico log={v.log} />
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <p className="text-[16px] font-semibold leading-[23.2px] text-verde">Status da versão</p>
          <LinhaDoTempo passos={v.passos} />
          <StatusPorRegiao v={v} podePublicar={podePublicar} />
          <Gerenciar v={v} itensErro={itensErro.length} podeEditar={podeEditar} podePublicar={podePublicar} />
        </div>
      </div>
    </>
  );
}

// -----------------------------------------------------------------------------
function tagItem(i: ItemView) {
  if (i.statusItem === "ERRO") return <Tag tom="erroForte">erro</Tag>;
  if (i.statusItem === "SUCESSO") return <Tag tom="verde">válido</Tag>;
  return <Tag tom="outline">pendente</Tag>;
}

function Antes({ i }: { i: ItemView }) {
  if (i.acao === "DIAS")
    return (
      <span className="flex flex-col text-[14px] leading-[20.3px]">
        <span className="text-grafite">
          Dias: <s className="text-texto-secundario">{listaDias(i.antes.dias)}</s>
        </span>
        <strong className={`font-bold ${i.statusItem === "ERRO" ? "text-grafite" : i.propria ? "text-[#2F6FA8]" : "text-verde"}`}>
          {listaDias(i.depois.dias)}
          {i.propria ? " · regra própria" : ""}
        </strong>
      </span>
    );
  return (
    <span className="flex flex-col text-[14px] leading-[20.3px]">
      <s className="text-texto-secundario">{i.antes.ativa ? "Liberada" : "Fechada"}</s>
      <strong className={`font-bold ${i.statusItem === "ERRO" ? "text-grafite" : i.depois.ativa ? "text-verde" : "text-erro"}`}>
        {i.depois.ativa ? `Liberada · ${listaDias(i.depois.dias)}` : "Fechada"}
      </strong>
    </span>
  );
}

function Diferencas({ v, filtro }: { v: Versao; filtro: FiltroVersao }) {
  const conta = {
    tudo: v.itens.length,
    areas: v.itens.filter((i) => i.acao !== "DIAS").length,
    dias: v.itens.filter((i) => i.acao === "DIAS").length,
    erro: v.itens.filter((i) => i.statusItem === "ERRO").length,
  };
  const itens = v.itens.filter((i) =>
    filtro === "areas" ? i.acao !== "DIAS" : filtro === "dias" ? i.acao === "DIAS" : filtro === "erro" ? i.statusItem === "ERRO" : true,
  );
  const cidades = [...new Set(itens.map((i) => i.cidade))];
  const link = (f: FiltroVersao) => `/publicacoes/${v.publicacao.id}${f === "tudo" ? "" : `?f=${f}`}`;

  return (
    <Card
      id="diferencas"
      titulo={v.anteriorId ? `O que mudou em relação à v${v.anteriorId}` : "O que mudou"}
      icone={<DiferencasIcon />}
    >
      <div className="flex flex-wrap gap-1.5">
        <ChipLink href={link("tudo")} ativo={filtro === "tudo"} label="Tudo" count={conta.tudo} />
        <ChipLink href={link("areas")} ativo={filtro === "areas"} label="Áreas" count={conta.areas} />
        <ChipLink href={link("dias")} ativo={filtro === "dias"} label="Dias" count={conta.dias} />
        {conta.erro > 0 && <ChipLink href={link("erro")} ativo={filtro === "erro"} label="Com erro" count={conta.erro} dot={DOT.erro} />}
      </div>

      {!itens.length && <EstadoVazio titulo="Nenhum item neste filtro" />}

      {cidades.map((cidade) => {
        const daCidade = itens.filter((i) => i.cidade === cidade);
        const grupos = new Map<string, ItemView[]>();
        for (const i of daCidade) {
          const k = i.nivel === "CIDADE" ? "Cidade" : i.caminho.join(" › ") || (i.nivel === "BAIRRO" ? "Bairros" : "");
          grupos.set(k, [...(grupos.get(k) ?? []), i]);
        }
        return (
          <div key={cidade} className="mt-4">
            <p className="text-[12px] font-bold uppercase leading-[17.4px] tracking-[0.6px] text-grafite">{cidade || "—"}</p>
            {[...grupos.entries()].map(([grupo, lista]) => {
              const temErro = lista.some((i) => i.statusItem === "ERRO");
              return (
                <div key={grupo} className={`ml-1 mt-2.5 border-l-[3px] pl-3.5 ${temErro ? "border-[#F3B4BD]" : "border-borda"}`}>
                  {grupo && <p className="text-[13px] font-bold leading-[18.9px] text-texto-secundario">{grupo}</p>}
                  <ul className="mt-1 flex flex-col gap-1">
                    {lista.map((i) => (
                      <li
                        key={i.id}
                        className={`grid grid-cols-1 items-center gap-x-4 gap-y-1 rounded-[6px] px-3 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_auto_auto] ${
                          i.statusItem === "ERRO" ? "bg-[#FDE8EA]" : ""
                        }`}
                      >
                        <strong className="text-[14px] font-bold leading-[20.3px] text-grafite">
                          {i.nome}
                          {i.nivel !== "RUA" && <span className="font-normal text-texto-secundario"> · {i.nivel === "BAIRRO" ? "bairro" : "cidade"}</span>}
                        </strong>
                        <Antes i={i} />
                        <span className={`font-mono text-[12.5px] font-medium leading-[18.1px] ${i.statusItem === "ERRO" ? "text-erro" : "text-texto-secundario"}`}>
                          {i.cep ? formatCep(i.cep) : plural(i.ceps.length, "CEP", "CEPs")}
                        </span>
                        <span className="justify-self-start sm:justify-self-end">{tagItem(i)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        );
      })}
    </Card>
  );
}

function CepsComErro({ itens, erro }: { itens: ItemView[]; erro: string | null }) {
  return (
    <Card id="ceps-erro" titulo="CEPs com erro" icone={<PinoIcon />} acao={<Tag tom="erro">{itens.length}</Tag>}>
      <div className="-mx-6 overflow-x-auto px-6">
        <table className="w-full min-w-[520px] border-separate border-spacing-0 text-left">
          <thead>
            <tr>
              {["CEP", "Rua · Bairro", "Motivo"].map((c) => (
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
            {itens.map((i) => (
              <tr key={i.id}>
                <td className="h-[65px] border-b border-[#EFEFEF] pl-[18px] pr-3 font-mono text-[12.5px] font-medium text-erro">
                  {i.cep ? formatCep(i.cep) : plural(i.ceps.length, "CEP", "CEPs")}
                </td>
                <td className="border-b border-[#EFEFEF] px-3 text-[14px] leading-[20.3px]">
                  <p className="font-bold text-grafite">{i.nome}</p>
                  <p className="text-texto-secundario">{[...i.caminho].reverse()[0] ?? i.cidade}</p>
                </td>
                <td className="border-b border-[#EFEFEF] px-3 text-[14px] leading-[20.3px] text-grafite">
                  {erro ?? "Recusado na validação"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[13px] leading-[18.9px] text-texto-secundario">
        O motivo por CEP (ViaCEP) chega quando o retorno do Iota.Hub estiver definido.
      </p>
    </Card>
  );
}

function LogTecnico({ log }: { log: Versao["log"] }) {
  const cor = { OK: "text-limao", ERR: "text-[#FF9A8A]", "--": "text-[#A8ADB0]" };
  return (
    <Card id="log" titulo="Log técnico" icone={<TerminalIcon />}>
      <ol className="overflow-x-auto rounded-[8px] bg-grafite px-4 py-[14px] font-mono text-[12.5px] leading-[22.1px] text-[#E8E8E8]">
        {log.map((l, i) => (
          <li key={i} className="whitespace-nowrap">
            <span className="text-[#A8ADB0]">{new Date(l.quando).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo" })}</span>{" "}
            <span className={cor[l.nivel]}>{l.nivel.padStart(3, " ")}</span> {l.texto}
          </li>
        ))}
      </ol>
    </Card>
  );
}

function LinhaDoTempo({ passos }: { passos: Versao["passos"] }) {
  return (
    <Card id="linha-tempo" titulo="Linha do tempo" icone={<RelogioIcon />}>
      {passos.length ? (
        <ol>
          {passos.map((p, i) => {
            const ultimo = i === passos.length - 1;
            const circulo = p.estado === "ok" ? "bg-verde" : p.estado === "erro" ? "bg-erro" : "border-2 border-[#D9D9D9] bg-white";
            const proximoOk = passos[i + 1]?.estado === "ok" && p.estado !== "erro";
            return (
              <li key={i} className="relative flex gap-3.5 pb-4 last:pb-0">
                {!ultimo && <span aria-hidden className={`absolute left-[10.5px] top-6 h-[calc(100%-24px)] w-0.5 ${proximoOk ? "bg-verde" : "bg-[#D9D9D9]"}`} />}
                <span className={`relative grid size-[23px] shrink-0 place-items-center rounded-full text-white ${circulo}`}>
                  {p.estado === "ok" && <CheckPassoIcon />}
                  {p.estado === "erro" && <XPassoIcon />}
                </span>
                <div>
                  <p className={`text-[15px] font-bold leading-[23px] ${p.estado === "erro" ? "text-erro" : p.estado === "pendente" ? "text-texto-secundario" : "text-grafite"}`}>
                    {p.titulo}
                  </p>
                  <p className="text-[13px] leading-[18.9px] text-texto-secundario">
                    {p.quando ? `${hora(p.quando)} · ` : ""}
                    {p.detalhe}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="text-[14px] text-texto-secundario">Ainda não enviada.</p>
      )}
    </Card>
  );
}

function StatusPorRegiao({ v, podePublicar }: { v: Versao; podePublicar: boolean }) {
  const protocolo = v.protocolos.join(" · ");
  return (
    <Card id="regioes" titulo="Status por região" icone={<MapaIcon />}>
      <ul className="flex flex-col gap-3">
        {v.regioes.map((r) => {
          const falhou = r.status === "falhou";
          return (
            <li key={r.cidade} className={`rounded-[8px] px-4 py-[13px] ${falhou ? "bg-[#FDE8EA]" : "bg-fundo-bloco"}`}>
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-[15px] font-bold leading-[21.8px] text-grafite">{r.cidade || "—"}</p>
                {protocolo && <p className="truncate font-mono text-[12.5px] font-medium text-grafite">{protocolo}</p>}
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                {falhou ? (
                  <StatusBadge dot={DOT.erro} branco>
                    Falha · VTEX mantida
                  </StatusBadge>
                ) : r.status === "publicada" ? (
                  <StatusBadge dot={DOT.verde}>Publicado na VTEX</StatusBadge>
                ) : v.publicacao.status === "ERRO" ? (
                  <StatusBadge dot={DOT.erro}>Não publicada</StatusBadge>
                ) : (
                  <StatusBadge dot={DOT.atencao}>Aguardando VTEX</StatusBadge>
                )}
                {falhou && podePublicar && v.publicacao.status === "ERRO" && !v.reenvioBloqueado ? (
                  <ReprocessarButton publicacaoId={v.publicacao.id} />
                ) : (
                  <span className="text-[13px] leading-[18.9px] text-texto-secundario">{plural(r.itens, "alteração", "alterações")}</span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function Gerenciar({
  v,
  itensErro,
  podeEditar,
  podePublicar,
}: {
  v: Versao;
  itensErro: number;
  podeEditar: boolean;
  podePublicar: boolean;
}) {
  const erro = v.publicacao.status === "ERRO";
  const publicadas = v.regioes.filter((r) => r.status === "publicada").map((r) => r.cidade);
  return (
    <Card id="gerenciar" titulo="Gerenciar versão" icone={<GerenciarIcon />}>
      <div className="flex flex-col gap-3">
        {erro && podeEditar && <CorrigirButton publicacaoId={v.publicacao.id} />}
        {erro && podePublicar && !v.reenvioBloqueado && <ReprocessarButton publicacaoId={v.publicacao.id} bloco />}
        {erro && v.reenvioBloqueado && (
          <p className="rounded-[6px] border border-borda bg-fundo-bloco px-4 py-[13px] text-[13px] leading-[18.9px] text-texto-secundario">
            {v.reenvioBloqueado}
          </p>
        )}
        <span className="[&>button]:h-11 [&>button]:w-full [&>button]:border-verde [&>button]:text-[15px] [&>button]:text-verde">
          <EmBreveButton variant="escuro-outline">Exportar assinantes impactados</EmBreveButton>
        </span>
        <span className="[&>button]:h-11 [&>button]:w-full [&>button]:text-[15px]">
          <EmBreveButton variant="neutro">Comparar com outra versão</EmBreveButton>
        </span>
        <p className="rounded-[6px] border border-[#EADFA3] bg-atencao-claro px-4 py-[13px] text-[13px] leading-[18.9px] text-grafite">
          {erro && !podeEditar
            ? "A publicação falhou e a VTEX mantém as regras anteriores. A Gestão ou a Logística pode corrigir."
            : erro
            ? `Corrigir abre um novo rascunho com ${itensErro ? plural(itensErro, "o item com erro", `os ${fmt(itensErro)} itens com erro`) : "os itens que não publicaram"}.${
                publicadas.length ? ` O que já foi publicado em ${publicadas.join(", ")} não muda.` : ""
              } ${podePublicar ? "Reenviar manda a mesma versão de novo." : "Quem publica a correção é a Gestão."}`
            : v.publicacao.status === "ENVIADO"
              ? "O Iota.Hub está processando. A VTEX passa a valer em ~15 min após a publicação."
              : podeEditar
                ? "Versão publicada. Para mudar algo, edite o território e publique uma nova versão."
                : "Versão publicada."}
        </p>
      </div>
    </Card>
  );
}
