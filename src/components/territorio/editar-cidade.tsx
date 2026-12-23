"use client";

import { useMemo, useState } from "react";
import type { EdicaoInput } from "@/app/(painel)/territorio/actions";
import { cortesDaArea, freteDaUf, type PoliticaArea } from "@/lib/territorio/frete";
import { DIAS, diaCurto, fmt, plural, searchKey, statusFrom } from "@/lib/territorio/status";
import { Caixa, DiaPicker, Gaveta, RodapeEdicao, botao, iguais, ordenar, useEdicao } from "./edicao";
import { SearchIcon } from "./icons";
import { StatusTag } from "./ui";

/*
 * Edição da cidade (roadmap 5.3). Sem frame no Figma: segue a gaveta do bairro
 * ("04 · Edição de área"). Status e dias da cidade no topo; embaixo, os bairros
 * com seleção em lote (aplicar dias, liberar, fechar, seguir a cidade).
 */

type Status = "ATIVO" | "INATIVO";
type CidadeForm = { status: Status; dias: number[] };
/** `dias` só vale quando o bairro não segue a cidade. */
type BairroForm = CidadeForm & { segueCidade: boolean };

export type BairroEdicao = {
  id: number;
  nome: string;
  assinantes: number;
  ruas: number;
  /** ruas com status ATIVO, mesmo com o bairro ou a cidade fechados */
  ruasAtivas: number;
  publicado: BairroForm;
  rascunho: BairroForm;
};

export type EditarCidadeProps = {
  fecharHref: string;
  estadoAtivo: boolean;
  estadoNome: string;
  uf: string;
  politicas: PoliticaArea[];
  cidade: { id: number; nome: string; assinantes: number; rascunho: CidadeForm };
  bairros: BairroEdicao[];
};

type Filtro = "todos" | "liberados" | "fechados" | "proprios";
const POR_VEZ = 100;

const bairroIgual = (a: BairroForm, b: BairroForm) =>
  a.status === b.status && a.segueCidade === b.segueCidade && (a.segueCidade || iguais(a.dias, b.dias));

export function EditarCidade({ fecharHref, estadoAtivo, estadoNome, uf, politicas, cidade, bairros }: EditarCidadeProps) {
  const [area, setArea] = useState<CidadeForm>(cidade.rascunho);
  const [form, setForm] = useState<Map<number, BairroForm>>(() => new Map(bairros.map((b) => [b.id, b.rascunho])));
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [diasLote, setDiasLote] = useState<number[]>([]);
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [limite, setLimite] = useState(POR_VEZ);
  const [confirmarFechar, setConfirmarFechar] = useState(false);

  const desejos = useMemo(() => {
    const out: EdicaoInput["desejos"] = [];
    if (area.status !== cidade.rascunho.status || !iguais(area.dias, cidade.rascunho.dias))
      out.push({ tipo: "CIDADE", id: cidade.id, status: area.status, dias: ordenar(area.dias) });
    for (const b of bairros) {
      const f = form.get(b.id)!;
      if (!bairroIgual(f, b.rascunho))
        out.push({ tipo: "BAIRRO", id: b.id, status: f.status, segueCidade: f.segueCidade, dias: f.segueCidade ? [] : ordenar(f.dias) });
    }
    return out;
  }, [area, form, cidade, bairros]);
  const edicao = useEdicao({ area: { cidadeId: cidade.id }, desejos, fecharHref });
  const { setErro } = edicao;

  // ---- estado derivado
  const cidadeLiberada = area.status === "ATIVO" && estadoAtivo;
  const linhas = bairros.map((b) => {
    const f = form.get(b.id)!;
    const ativo = f.status === "ATIVO";
    return {
      b,
      f,
      ativo,
      liberadas: ativo ? b.ruasAtivas : 0,
      status: statusFrom(cidadeLiberada && ativo, b.ruasAtivas, b.ruas),
      dias: f.segueCidade ? area.dias : f.dias,
    };
  });
  const ruasTotal = linhas.reduce((s, l) => s + l.b.ruas, 0);
  const ruasLiberaveis = linhas.reduce((s, l) => s + l.liberadas, 0);
  const seguem = linhas.filter((l) => l.f.segueCidade).length;
  const abertos = linhas.filter((l) => l.status !== "fechado").length;

  const passa: Record<Filtro, (l: (typeof linhas)[number]) => boolean> = {
    todos: () => true,
    liberados: (l) => l.ativo,
    fechados: (l) => !l.ativo,
    proprios: (l) => !l.f.segueCidade,
  };
  const termo = searchKey(busca.trim());
  const filtradas = linhas.filter((l) => passa[filtro](l) && (!termo || searchKey(l.b.nome).includes(termo)));
  const selFiltradas = filtradas.filter((l) => sel.has(l.b.id)).length;
  const foraDoFiltro = sel.size - selFiltradas;
  const todas = filtradas.length > 0 && selFiltradas === filtradas.length;
  const algumas = sel.size > 0 && !todas;

  // Só os dias com política de envio na UF: a publicação recusa os outros.
  const diasDaUf = freteDaUf(politicas, uf).dias;
  const diasVisiveis = DIAS.filter((d) => diasDaUf.includes(d.n) || area.dias.includes(d.n));
  const cortes = cortesDaArea(politicas, uf, area.dias);

  const emLote = (fn: (f: BairroForm) => BairroForm) => {
    setErro(null);
    setForm((m) => {
      const n = new Map(m);
      for (const id of sel) n.set(id, fn(n.get(id)!));
      return n;
    });
  };
  const aplicarDias = () =>
    diasLote.length
      ? emLote((f) => ({ ...f, segueCidade: false, dias: ordenar(diasLote) }))
      : setErro("Escolha os dias antes de aplicar.");
  const alternar = (id: number) =>
    setSel((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  const filtrar = (f: Filtro) => {
    setFiltro(f);
    setLimite(POR_VEZ);
  };

  const chips: { key: Filtro; label: string }[] = [
    { key: "todos", label: "Todos" },
    { key: "liberados", label: "Liberados" },
    { key: "fechados", label: "Fechados" },
    { key: "proprios", label: "Dias próprios" },
  ];

  return (
    <Gaveta
      rotulo="Editar cidade"
      nome={cidade.nome}
      tag={<StatusTag status={statusFrom(cidadeLiberada, ruasLiberaveis, ruasTotal)} genero="f" />}
      descricao={
        <>
          {plural(bairros.length, "bairro", "bairros")} · {fmt(abertos)} com entrega · {plural(cidade.assinantes, "assinante", "assinantes")}
        </>
      }
      fecharHref={fecharHref}
      rodape={<RodapeEdicao fecharHref={fecharHref} edicao={edicao} onde="nesta cidade" />}
    >
      {confirmarFechar ? (
        <div role="alertdialog" aria-labelledby="fechar-titulo" className="rounded-[10px] border border-[#F2B8C0] bg-erro-claro px-4 py-4">
          <p id="fechar-titulo" className="flex gap-2.5 text-[14.5px] leading-[1.45] text-grafite">
            <span aria-hidden className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-erro text-[12px] font-bold text-white">
              !
            </span>
            <span>
              <strong className="font-bold">Fechar {cidade.nome} inteira?</strong>{" "}
              {plural(ruasLiberaveis, "rua sai", "ruas saem")} da área depois da publicação. Os assinantes que perdem a entrega aparecem no
              resumo antes de você salvar.
            </span>
          </p>
          <div className="mt-3 flex justify-end gap-2.5">
            <button type="button" onClick={() => setConfirmarFechar(false)} className={botao("neutro")}>
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                setArea((a) => ({ ...a, status: "INATIVO" }));
                setConfirmarFechar(false);
              }}
              className={botao("perigo")}
            >
              Sim, fechar a cidade
            </button>
          </div>
        </div>
      ) : (
        <section aria-labelledby="cidade-dias" className="rounded-[10px] border border-borda px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="cidade-dias" className="text-[15px] font-semibold text-grafite">
              Dias da cidade
            </h3>
            {area.status === "ATIVO" ? (
              <button type="button" onClick={() => setConfirmarFechar(true)} className={botao("perigo-outline")}>
                Fechar a cidade
              </button>
            ) : (
              <button type="button" onClick={() => setArea((a) => ({ ...a, status: "ATIVO" }))} className={botao("verde-outline")}>
                Liberar a cidade
              </button>
            )}
          </div>
          <DiaPicker
            className="mt-3"
            dias={area.dias}
            visiveis={diasVisiveis}
            onChange={(dias) => setArea((a) => ({ ...a, dias }))}
            rotulo="Dias de entrega da cidade"
          />
          {area.status === "ATIVO" && cortes.length > 0 && (
            <p className="mt-2 text-[13px] leading-[1.45] text-grafite">
              <span className="font-semibold">Corte:</span> {cortes.map((c) => c.texto).join(" · ")}
            </p>
          )}
          <p className="mt-2.5 text-[13px] leading-[1.45] text-texto-secundario">
            {area.status === "INATIVO"
              ? "Cidade fechada: nenhuma rua recebe entrega, mesmo as liberadas."
              : !estadoAtivo
                ? `${estadoNome} está fechado: a cidade só passa a receber quando o estado for liberado.`
                : ruasLiberaveis === 0
                  ? "Nenhuma rua está liberada nesta cidade. Para ter entrega, libere os bairros e inclua as ruas na edição de cada bairro."
                  : `${plural(seguem, "bairro segue", "bairros seguem")} estes dias. Os outros ${fmt(bairros.length - seguem)} têm dias próprios e não mudam aqui.`}
          </p>
        </section>
      )}

      <div className="flex flex-col gap-2.5">
        <label className="flex h-11 items-center gap-2.5 rounded-full border border-borda-forte bg-white px-4 text-texto-secundario focus-within:border-verde">
          <SearchIcon />
          <input
            type="search"
            value={busca}
            onChange={(e) => {
              setBusca(e.target.value);
              setLimite(POR_VEZ);
            }}
            placeholder="Buscar bairro"
            aria-label="Buscar bairro"
            className="w-full bg-transparent text-[15px] text-grafite outline-none placeholder:text-texto-secundario"
          />
        </label>
        <div role="group" aria-label="Mostrar" className="flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <button
              key={c.key}
              type="button"
              aria-pressed={filtro === c.key}
              onClick={() => filtrar(c.key)}
              className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde ${
                filtro === c.key ? "bg-grafite text-white" : "border border-[#D6D6D6] bg-white text-grafite hover:bg-fundo-bloco"
              }`}
            >
              {c.label} <span className="font-normal">{fmt(linhas.filter(passa[c.key]).length)}</span>
            </button>
          ))}
        </div>
      </div>

      <section
        aria-label="Alterar bairros selecionados"
        className={`rounded-[10px] border px-4 py-4 ${sel.size ? "border-limao bg-limao-claro" : "border-borda bg-fundo-bloco"}`}
      >
        <div className="flex items-center justify-between gap-3">
          <label className="flex cursor-pointer items-center gap-2.5 text-[15px] font-semibold text-grafite">
            <Caixa
              marcada={todas}
              parcial={algumas}
              onChange={() => setSel(todas || algumas ? new Set() : new Set(filtradas.map((l) => l.b.id)))}
              rotulo={todas || algumas ? "Limpar seleção" : "Selecionar todos os bairros da lista"}
            />
            <span>
              {sel.size ? plural(sel.size, "bairro selecionado", "bairros selecionados") : "Selecione bairros para alterar em lote"}
              {foraDoFiltro > 0 && <span className="font-normal text-texto-secundario"> ({fmt(foraDoFiltro)} fora da lista abaixo)</span>}
            </span>
          </label>
          {sel.size > 0 && (
            <button type="button" onClick={() => setSel(new Set())} className="cursor-pointer text-[14px] text-verde underline underline-offset-2">
              Limpar
            </button>
          )}
        </div>
        {sel.size > 0 && (
          <>
            <DiaPicker className="mt-3.5" dias={diasLote} visiveis={diasVisiveis} onChange={setDiasLote} rotulo="Dias para os bairros selecionados" />
            <div className="mt-3.5 flex flex-wrap gap-2.5">
              <button type="button" onClick={aplicarDias} className={botao("verde")}>
                Aplicar dias
              </button>
              <button type="button" onClick={() => emLote((f) => ({ ...f, segueCidade: true, dias: [] }))} className={botao("neutro")}>
                Seguir a cidade
              </button>
              <button type="button" onClick={() => emLote((f) => ({ ...f, status: "ATIVO" }))} className={botao("verde-outline")}>
                Liberar
              </button>
              <button type="button" onClick={() => emLote((f) => ({ ...f, status: "INATIVO" }))} className={botao("perigo-outline")}>
                Fechar
              </button>
            </div>
            <p className="mt-3 text-[13px] leading-[1.45] text-texto-secundario">
              Aplicar dias deixa o bairro com <strong className="font-semibold text-[#2F6FA8]">dias próprios</strong>. Ruas com regra própria
              mantêm os delas.
            </p>
          </>
        )}
      </section>

      <div className="overflow-hidden rounded-[10px]">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="bg-cinza text-[12px] font-bold uppercase tracking-[0.6px] text-grafite">
              <th scope="col" className="w-10 py-2.5 pl-3.5">
                <span className="sr-only">Selecionar</span>
              </th>
              <th scope="col" className="py-2.5 pl-1.5">Bairro</th>
              <th scope="col" className="py-2.5">Status</th>
              <th scope="col" className="py-2.5">Dias</th>
              <th scope="col" className="py-2.5 pr-3.5 text-right">Assin.</th>
            </tr>
          </thead>
          <tbody>
            {filtradas.slice(0, limite).map(({ b, f, status, dias }) => {
              const marcada = sel.has(b.id);
              const aberto = status !== "fechado";
              return (
                <tr key={b.id} className={`border-b border-cinza align-middle ${marcada ? "bg-limao-claro" : ""}`}>
                  <td className="py-3 pl-3.5">
                    <Caixa marcada={marcada} onChange={() => alternar(b.id)} rotulo={`Selecionar ${b.nome}`} />
                  </td>
                  <td className="py-3 pl-1.5 pr-2">
                    <p className={`text-[14.5px] font-semibold leading-5 ${aberto ? "text-grafite" : "text-desabilitado-texto"}`}>{b.nome}</p>
                    <p className="text-[12.5px] text-texto-secundario">
                      {fmt(b.ruasAtivas)} de {plural(b.ruas, "rua", "ruas")} na área
                    </p>
                    {!bairroIgual(f, b.publicado) && (
                      <span className="mt-1 inline-flex h-5 items-center rounded-full bg-limao px-2 text-[11.5px] font-semibold text-[#3F4A00]">
                        pendente
                      </span>
                    )}
                  </td>
                  <td className="py-3 pr-2">
                    <StatusTag status={status} />
                  </td>
                  <td className="py-3 pr-2">
                    {aberto && dias.length ? (
                      <span
                        role="img"
                        className="flex max-w-[110px] flex-wrap gap-1"
                        aria-label={`${dias.map(diaCurto).join(", ")}${f.segueCidade ? "" : " (dias próprios)"}`}
                      >
                        {dias.map((d) => (
                          <span
                            key={d}
                            aria-hidden
                            className={`inline-flex h-6 items-center rounded-full px-2 text-[12px] font-semibold text-white ${f.segueCidade ? "bg-verde" : "bg-[#2F6FA8]"}`}
                          >
                            {diaCurto(d)}
                          </span>
                        ))}
                      </span>
                    ) : (
                      <span className="text-desabilitado-texto">—</span>
                    )}
                  </td>
                  <td className="py-3 pr-3.5 text-right text-[14.5px] text-grafite">{fmt(b.assinantes)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!filtradas.length && (
          <p className="px-4 py-6 text-[14px] text-texto-secundario">
            {bairros.length ? "Nenhum bairro com este filtro." : "Nenhum bairro cadastrado nesta cidade."}
          </p>
        )}
        {filtradas.length > limite && (
          <div className="flex items-center justify-between gap-3 px-3.5 py-3">
            <span className="text-[13px] text-texto-secundario">
              Mostrando {fmt(limite)} de {fmt(filtradas.length)}
            </span>
            <button type="button" onClick={() => setLimite((n) => n + POR_VEZ)} className={botao("neutro")}>
              Mostrar mais
            </button>
          </div>
        )}
      </div>
    </Gaveta>
  );
}
