"use client";

import { cortesDaArea, type PoliticaArea } from "@/lib/territorio/frete";
import { useMemo, useState } from "react";
import type { EdicaoInput } from "@/app/(painel)/territorio/actions";
import { DIAS, diaCurto, fmt, formatCep, plural, statusFrom, type AreaStatus } from "@/lib/territorio/status";
import { Caixa, DiaPicker, Gaveta, RodapeEdicao, botao, iguais, ordenar, useEdicao } from "./edicao";
import { StatusTag } from "./ui";

/*
 * Figma "04 · Edição de área" (2868:1945): gaveta lateral sobre o bairro.
 * Seleção de ruas com ações em lote (aplicar dias, incluir/tirar da área,
 * seguir o bairro), confirmação para fechar o bairro e "Salvar no rascunho".
 * Os dias do bairro não aparecem no frame; ficam no topo da gaveta.
 */

type Status = "ATIVO" | "INATIVO";
type AreaForm = { status: Status; dias: number[]; segueCidade: boolean };
type RuaForm = { status: Status; dias: number[]; segueBairro: boolean };

export type RuaEdicao = {
  id: number;
  logradouro: string;
  cep: string;
  assinantes: number;
  publicado: RuaForm;
  rascunho: RuaForm;
};

export type EditarAreaProps = {
  fecharHref: string;
  cidadeAtiva: boolean;
  cidadeNome: string;
  diasCidade: number[];
  /** políticas de envio ativas da UF (corte de cada dia) */
  politicas: PoliticaArea[];
  bairro: {
    id: number;
    nome: string;
    assinantes: number;
    publicado: AreaForm;
    rascunho: AreaForm;
  };
  ruas: RuaEdicao[];
};

const ruaIgual = (a: RuaForm, b: RuaForm) =>
  a.status === b.status && a.segueBairro === b.segueBairro && (a.segueBairro || iguais(a.dias, b.dias));

export function EditarArea({ fecharHref, cidadeAtiva, cidadeNome, diasCidade, politicas, bairro, ruas }: EditarAreaProps) {
  const [area, setArea] = useState<AreaForm>(bairro.rascunho);
  const [form, setForm] = useState<Map<number, RuaForm>>(() => new Map(ruas.map((r) => [r.id, r.rascunho])));
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [diasLote, setDiasLote] = useState<number[]>([]);
  const [confirmarFechar, setConfirmarFechar] = useState(false);

  // ---- estado derivado
  const bairroLiberado = area.status === "ATIVO" && cidadeAtiva;
  const efetiva = (r: RuaForm) => ({
    liberada: bairroLiberado && r.status === "ATIVO",
    dias: r.segueBairro ? area.dias : r.dias,
  });
  const liberadas = ruas.filter((r) => efetiva(form.get(r.id)!).liberada).length;
  const statusBairro: AreaStatus = statusFrom(bairroLiberado, liberadas, ruas.length);

  const desejos = useMemo(() => {
    const out: EdicaoInput["desejos"] = [];
    // Quem segue a cidade só ganha dias próprios se os dias mudarem aqui.
    const segueCidade = bairro.rascunho.segueCidade && iguais(area.dias, bairro.rascunho.dias);
    if (area.status !== bairro.rascunho.status || !iguais(area.dias, bairro.rascunho.dias))
      out.push({ tipo: "BAIRRO", id: bairro.id, status: area.status, segueCidade, dias: segueCidade ? [] : ordenar(area.dias) });
    for (const r of ruas) {
      const f = form.get(r.id)!;
      if (!ruaIgual(f, r.rascunho))
        out.push({ tipo: "RUA", id: r.id, status: f.status, segueBairro: f.segueBairro, dias: f.segueBairro ? [] : ordenar(f.dias) });
    }
    return out;
  }, [area, form, bairro, ruas]);
  const edicao = useEdicao({ area: { bairroId: bairro.id }, desejos, fecharHref });
  const { setErro } = edicao;

  // ---- ações em lote
  const emLote = (fn: (r: RuaForm) => RuaForm) =>
    setForm((m) => {
      const n = new Map(m);
      for (const id of sel) n.set(id, fn(n.get(id)!));
      return n;
    });
  const aplicarDias = () => {
    if (!diasLote.length) return setErro("Escolha os dias antes de aplicar.");
    setErro(null);
    emLote((r) => ({ ...r, segueBairro: false, dias: ordenar(diasLote) }));
  };
  const toggleSel = (id: number) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const todas = sel.size === ruas.length && ruas.length > 0;
  const algumas = sel.size > 0 && !todas;

  const assinantesLiberados = ruas.filter((r) => efetiva(form.get(r.id)!).liberada).reduce((s, r) => s + r.assinantes, 0);
  const diasVisiveis = DIAS.filter((d) => d.n !== 7 || area.dias.includes(7) || diasLote.includes(7));

  return (
    <Gaveta
      rotulo="Editar área"
      nome={bairro.nome}
      tag={<StatusTag status={statusBairro} />}
      descricao={
        <>
          {plural(ruas.length, "rua", "ruas")} · {plural(liberadas, "liberada", "liberadas")} ·{" "}
          {plural(bairro.assinantes, "assinante", "assinantes")}
        </>
      }
      fecharHref={fecharHref}
      rodape={<RodapeEdicao fecharHref={fecharHref} edicao={edicao} onde="neste bairro" />}
    >
      {/* Bairro: status e dias */}
      {confirmarFechar ? (
        <div role="alertdialog" aria-labelledby="fechar-titulo" className="rounded-[10px] border border-[#F2B8C0] bg-erro-claro px-4 py-4">
          <p id="fechar-titulo" className="flex gap-2.5 text-[14.5px] leading-[1.45] text-grafite">
            <span aria-hidden className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-erro text-[12px] font-bold text-white">
              !
            </span>
            <span>
              <strong className="font-bold">Fechar {bairro.nome}?</strong> {plural(liberadas, "rua sai", "ruas saem")} da área e{" "}
              <strong className="font-bold">{plural(assinantesLiberados, "assinante fica", "assinantes ficam")}</strong> sem entrega depois
              da publicação.{" "}
              {cortesDaArea(politicas, politicas[0]?.uf ?? "", bairro.publicado.dias).length > 0 &&
                `Vale o corte de cada dia: ${cortesDaArea(politicas, politicas[0]?.uf ?? "", bairro.publicado.dias)
                  .map((c) => c.texto)
                  .join("; ")}.`}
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
              Sim, fechar o bairro
            </button>
          </div>
        </div>
      ) : (
        <section aria-labelledby="bairro-dias" className="rounded-[10px] border border-borda px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="bairro-dias" className="text-[15px] font-semibold text-grafite">
              Dias do bairro
            </h3>
            {area.status === "ATIVO" ? (
              <button type="button" onClick={() => setConfirmarFechar(true)} className={botao("perigo-outline")}>
                Fechar o bairro
              </button>
            ) : (
              <button type="button" onClick={() => setArea((a) => ({ ...a, status: "ATIVO" }))} className={botao("verde-outline")}>
                Liberar o bairro
              </button>
            )}
          </div>
          <DiaPicker
            className="mt-3"
            dias={area.dias}
            visiveis={diasVisiveis}
            onChange={(dias) => setArea((a) => ({ ...a, dias }))}
            rotulo="Dias de entrega do bairro"
          />
          {area.status === "ATIVO" && area.dias.length > 0 && politicas.length > 0 && (
            <p className="mt-2 text-[13px] leading-[1.45] text-grafite">
              <span className="font-semibold">Corte:</span>{" "}
              {cortesDaArea(politicas, politicas[0].uf, area.dias)
                .map((c) => c.texto)
                .join(" · ")}
            </p>
          )}
          <p className="mt-2.5 text-[13px] leading-[1.45] text-texto-secundario">
            {area.status === "INATIVO"
              ? "Bairro fechado: nenhuma rua recebe entrega, mesmo as liberadas."
              : !cidadeAtiva
                ? `${cidadeNome} está fechada: as ruas só passam a receber quando a cidade for liberada.`
                : iguais(area.dias, diasCidade)
                  ? `Mesmos dias de ${cidadeNome}. Ruas com regra própria mantêm os próprios dias.`
                  : "Ruas com regra própria mantêm os próprios dias."}
          </p>
        </section>
      )}

      {/* Seleção em lote */}
      <section
        aria-label="Alterar ruas selecionadas"
        className={`rounded-[10px] border px-4 py-4 ${sel.size ? "border-limao bg-limao-claro" : "border-borda bg-fundo-bloco"}`}
      >
        <div className="flex items-center justify-between gap-3">
          <label className="flex cursor-pointer items-center gap-2.5 text-[15px] font-semibold text-grafite">
            <Caixa
              marcada={todas}
              parcial={algumas}
              onChange={() => setSel(todas || algumas ? new Set() : new Set(ruas.map((r) => r.id)))}
              rotulo={todas || algumas ? "Limpar seleção" : "Selecionar todas as ruas"}
            />
            {sel.size ? plural(sel.size, "rua selecionada", "ruas selecionadas") : "Selecione ruas para alterar em lote"}
          </label>
          {sel.size > 0 && (
            <button type="button" onClick={() => setSel(new Set())} className="text-[14px] text-verde underline underline-offset-2">
              Limpar
            </button>
          )}
        </div>
        {sel.size > 0 && (
          <>
            <DiaPicker className="mt-3.5" dias={diasLote} visiveis={diasVisiveis} onChange={setDiasLote} rotulo="Dias para as ruas selecionadas" />
            <div className="mt-3.5 flex flex-wrap gap-2.5">
              <button type="button" onClick={aplicarDias} className={botao("verde")}>
                Aplicar dias
              </button>
              <button type="button" onClick={() => emLote((r) => ({ ...r, status: "ATIVO" }))} className={botao("verde-outline")}>
                Incluir na área
              </button>
              <button type="button" onClick={() => emLote((r) => ({ ...r, status: "INATIVO" }))} className={botao("perigo-outline")}>
                Tirar da área
              </button>
              <button type="button" onClick={() => emLote((r) => ({ ...r, segueBairro: true }))} className={botao("neutro")}>
                Seguir o bairro
              </button>
            </div>
            <p className="mt-3 text-[13px] text-texto-secundario">
              Aplicar dias diferentes do bairro marca as ruas como <strong className="font-semibold text-[#2F6FA8]">regra própria</strong>.
            </p>
          </>
        )}
      </section>

      {/* Ruas */}
      <div className="overflow-hidden rounded-[10px]">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="bg-cinza text-[12px] font-bold uppercase tracking-[0.6px] text-grafite">
              <th scope="col" className="w-10 py-2.5 pl-3.5">
                <span className="sr-only">Selecionar</span>
              </th>
              <th scope="col" className="py-2.5 pl-1.5">Rua · CEP</th>
              <th scope="col" className="py-2.5">Status</th>
              <th scope="col" className="py-2.5">Dias</th>
              <th scope="col" className="py-2.5 pr-3.5 text-right">Assin.</th>
            </tr>
          </thead>
          <tbody>
            {ruas.map((r) => {
              const f = form.get(r.id)!;
              const e = efetiva(f);
              const marcada = sel.has(r.id);
              const mudou = !ruaIgual(f, r.publicado);
              return (
                <tr key={r.id} className={`border-b border-cinza align-middle ${marcada ? "bg-limao-claro" : ""}`}>
                  <td className="py-3 pl-3.5">
                    <Caixa marcada={marcada} onChange={() => toggleSel(r.id)} rotulo={`Selecionar ${r.logradouro}`} />
                  </td>
                  <td className="py-3 pl-1.5 pr-2">
                    <p className={`text-[14.5px] font-semibold leading-5 ${e.liberada ? "text-grafite" : "text-desabilitado-texto"}`}>{r.logradouro}</p>
                    <p className="font-mono text-[12.5px] font-medium text-grafite">{formatCep(r.cep)}</p>
                    {mudou && (
                      <span className="mt-1 inline-flex h-5 items-center rounded-full bg-limao px-2 text-[11.5px] font-semibold text-[#3F4A00]">
                        pendente
                      </span>
                    )}
                  </td>
                  <td className="py-3 pr-2">
                    <StatusTag status={e.liberada ? "liberado" : "fechado"} genero="f" />
                  </td>
                  <td className="py-3 pr-2">
                    {e.liberada && e.dias.length ? (
                      <span className="flex max-w-[110px] flex-wrap gap-1" aria-label={`${e.dias.map(diaCurto).join(", ")}${f.segueBairro ? "" : " (regra própria)"}`}>
                        {e.dias.map((d) => (
                          <span
                            key={d}
                            aria-hidden
                            className={`inline-flex h-6 items-center rounded-full px-2 text-[12px] font-semibold text-white ${f.segueBairro ? "bg-verde" : "bg-[#2F6FA8]"}`}
                          >
                            {diaCurto(d)}
                          </span>
                        ))}
                      </span>
                    ) : (
                      <span className="text-desabilitado-texto">—</span>
                    )}
                  </td>
                  <td className="py-3 pr-3.5 text-right text-[14.5px] text-grafite">{fmt(r.assinantes)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!ruas.length && <p className="px-4 py-6 text-[14px] text-texto-secundario">Nenhuma rua cadastrada neste bairro.</p>}
      </div>
    </Gaveta>
  );
}
