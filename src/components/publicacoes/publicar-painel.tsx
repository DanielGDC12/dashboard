"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { publicarAction, descartarAction, definirVigenciaAction } from "@/app/(painel)/publicacoes/actions";
import { Dialog, FormError } from "@/components/usuarios/dialog";
import { pillClass } from "@/components/territorio/ui";
import { CalendarioIcon, InfoIcon, PublicarIcon } from "./icons";
import { dataCurta } from "./ui";

/*
 * Figma 05 › coluna direita: "Quando passa a valer" (escolhe a vigência que vai
 * no payload; trocar a data grava a vigência e recalcula o impacto, Fase 3.6)
 * e "Publicar versão vNN" (motivo). Sem confirmação de aviso aos
 * assinantes: o painel não gere assinaturas (08/12/2026).
 */

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const SEMANA = ["DOM", "SEG", "TER", "QUA", "QUI", "SEX", "SÁB"];

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const utc = (s: string) => new Date(`${s}T12:00:00Z`);
/** ISO 1 = segunda … 7 = domingo */
const isoDia = (s: string) => ((utc(s).getUTCDay() + 6) % 7) + 1;

function primeiraEntrega(aPartirDe: string, dias: number[]) {
  if (!dias.length) return null;
  const d = utc(aPartirDe);
  for (let i = 0; i < 14; i++) {
    const s = ymd(d);
    if (dias.includes(isoDia(s))) return s;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return null;
}

export function PublicarPainel({
  publicacaoId,
  hoje,
  vigenciaInicial,
  diasNovos,
  temAnalise,
  impactados,
  podePublicar,
}: {
  publicacaoId: number;
  hoje: string;
  vigenciaInicial: string;
  diasNovos: number[];
  temAnalise: boolean;
  impactados: number;
  /** Logística prepara o rascunho (data, itens, descartar), mas não publica. */
  podePublicar: boolean;
}) {
  const router = useRouter();
  const [vigencia, setVigencia] = useState(vigenciaInicial);
  const [mes, setMes] = useState(() => ({ ano: Number(vigenciaInicial.slice(0, 4)), mes: Number(vigenciaInicial.slice(5, 7)) - 1 }));
  const [recalculando, startRecalculo] = useTransition();
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, startTransition] = useTransition();
  const [descartarAberto, setDescartarAberto] = useState(false);
  const [erroDescartar, setErroDescartar] = useState<string | null>(null);
  const [descartando, startDescartar] = useTransition();

  const entrega = primeiraEntrega(vigencia, diasNovos);
  const pronto = motivo.trim().length >= 3;

  const celulas = useMemo(() => {
    const primeiro = new Date(Date.UTC(mes.ano, mes.mes, 1, 12));
    const inicio = new Date(primeiro);
    inicio.setUTCDate(1 - primeiro.getUTCDay());
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(inicio);
      d.setUTCDate(inicio.getUTCDate() + i);
      return { data: ymd(d), dia: d.getUTCDate(), doMes: d.getUTCMonth() === mes.mes };
    }).filter((c, i, arr) => i < 35 || arr.slice(35).some((x) => x.doMes));
  }, [mes]);

  const navegar = (delta: number) =>
    setMes((m) => {
      const t = m.mes + delta;
      return { ano: m.ano + Math.floor(t / 12), mes: ((t % 12) + 12) % 12 };
    });
  const podeVoltar = mes.ano > Number(hoje.slice(0, 4)) || mes.mes > Number(hoje.slice(5, 7)) - 1;

  /** Troca a vigência: grava e recalcula o impacto no servidor, depois atualiza a página. */
  function escolherVigencia(data: string) {
    if (data === vigencia) return;
    const anterior = vigencia;
    setVigencia(data);
    setErro(null);
    startRecalculo(async () => {
      const r = await definirVigenciaAction({ publicacaoId, data });
      if (!r.ok) {
        setVigencia(anterior);
        setErro(r.erro);
        return;
      }
      if (r.recalculada) router.refresh();
    });
  }

  function publicar() {
    setErro(null);
    startTransition(async () => {
      const r = await publicarAction({ publicacaoId, motivo, aplicarAPartirDe: vigencia });
      if ("tentativa" in r && r.tentativa > 0) {
        router.push(`/publicacoes/${publicacaoId}`);
        return;
      }
      setErro(r.erro ?? "Não foi possível publicar.");
    });
  }

  function descartar() {
    setErroDescartar(null);
    startDescartar(async () => {
      const r = await descartarAction(publicacaoId);
      if (r.ok) router.push("/");
      else setErroDescartar(r.erro);
    });
  }

  return (
    <>
      <section aria-labelledby="vigencia-titulo" className="rounded-[10px] border border-borda bg-white px-6 pb-6 pt-[22px]">
        <h2 id="vigencia-titulo" className="flex items-center gap-2 text-[18px] font-semibold leading-6 text-grafite">
          <span className="text-verde">
            <CalendarioIcon />
          </span>
          Quando passa a valer
        </h2>

        <p className="mt-4 flex items-start gap-2.5 rounded-[6px] border border-[#E0E0E0] bg-fundo-bloco px-4 py-[13px] text-[14px] font-bold leading-[20.3px] text-verde">
          <span className="mt-px shrink-0 text-grafite">
            <InfoIcon />
          </span>
          Vale para pedidos a partir de {dataCurta(vigencia)}
        </p>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => navegar(-1)}
              disabled={!podeVoltar}
              aria-label="Mês anterior"
              className="grid size-7 cursor-pointer place-items-center rounded-full text-[15px] text-grafite hover:bg-fundo-bloco disabled:cursor-not-allowed disabled:opacity-30"
            >
              ‹
            </button>
            <p className="min-w-[120px] text-center text-[15px] font-bold leading-[21.8px] text-grafite" aria-live="polite">
              {MESES[mes.mes]} {mes.ano}
            </p>
            <button
              type="button"
              onClick={() => navegar(1)}
              aria-label="Próximo mês"
              className="grid size-7 cursor-pointer place-items-center rounded-full text-[15px] text-grafite hover:bg-fundo-bloco"
            >
              ›
            </button>
          </div>
          <div className="flex items-center gap-3 text-[12px] font-semibold leading-[17.4px] text-grafite">
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="size-2.5 rounded-full bg-limao" />
              Passa a valer
            </span>
            {diasNovos.length > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden className="size-2.5 rounded-full bg-verde" />
                1ª entrega nova
              </span>
            )}
          </div>
        </div>

        <div role="grid" aria-label="Escolha a data em que a versão passa a valer" className="mt-3 grid grid-cols-7 gap-y-1.5 text-center">
          {SEMANA.map((s) => (
            <span key={s} role="columnheader" className="pb-1.5 text-[12px] font-bold leading-[17.4px] text-desabilitado-texto">
              {s}
            </span>
          ))}
          {celulas.map((c) => {
            const passado = c.data < hoje;
            const sel = c.data === vigencia;
            const ent = c.data === entrega && !sel;
            return (
              <button
                key={c.data}
                type="button"
                role="gridcell"
                aria-selected={sel}
                aria-label={`${dataCurta(c.data)}${ent ? " · 1ª entrega nova" : ""}`}
                disabled={passado || recalculando}
                onClick={() => escolherVigencia(c.data)}
                className={`mx-auto grid size-[38px] place-items-center rounded-full text-[15px] leading-[21.8px] transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-verde ${
                  sel
                    ? "bg-limao font-bold text-grafite"
                    : ent
                      ? "bg-verde font-bold text-white"
                      : passado || !c.doMes
                        ? "cursor-default text-[#C4C4C4]"
                        : "cursor-pointer text-grafite hover:bg-fundo-bloco"
                } ${c.data === hoje && !sel ? "font-bold underline" : ""}`}
              >
                {c.dia}
              </button>
            );
          })}
        </div>

        <div className="mt-4 rounded-r-[6px] rounded-l-[2px] border-l-4 border-verde bg-verde-claro px-4 py-[13px]">
          <p className="text-[14px] font-semibold leading-[20.3px] text-verde">Tempo até valer na loja</p>
          <p className="text-[18px] font-bold leading-[26.1px] text-grafite">~15 min após publicar</p>
        </div>
      </section>

      <section aria-labelledby="publicar-titulo" className="rounded-[10px] border border-borda bg-white px-6 pb-6 pt-[22px]">
        <h2 id="publicar-titulo" className="flex items-center gap-2 text-[18px] font-semibold leading-6 text-grafite">
          <span className="text-verde">
            <PublicarIcon />
          </span>
          {podePublicar ? "Publicar versão" : "Rascunho"} v{publicacaoId}
        </h2>

        <form
          className="mt-4 flex flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            if (podePublicar && pronto && !pendente) publicar();
          }}
        >
          {podePublicar && (
            <>
              <label htmlFor="motivo" className="text-[13px] font-bold leading-[18.9px] text-grafite">
                Motivo da alteração
              </label>
              <textarea
                id="motivo"
                required
                rows={3}
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                placeholder="Ex.: nova rota de quinta na Zona Sul"
                className="mt-[6px] min-h-[89px] resize-y rounded-[6px] border border-[#D9D9D9] bg-white px-[14px] py-3 text-[15px] leading-[19.5px] text-grafite placeholder:text-desabilitado-texto focus:border-verde focus:outline-none focus:ring-2 focus:ring-verde/20"
              />
            </>
          )}

          <p className="mt-[14px] rounded-[8px] border border-borda bg-fundo-bloco px-[14px] py-3 text-[13px] leading-[18.9px] text-texto-secundario">
            {recalculando
              ? "Recalculando o impacto para a nova data…"
              : !temAnalise
              ? "Esta versão ainda não tem análise de impacto."
              : impactados > 0
                ? `${impactados.toLocaleString("pt-BR")} ${impactados === 1 ? "assinatura impactada" : "assinaturas impactadas"}.`
                : "Nenhuma assinatura impactada."}{" "}
            Publicar envia só as regras de frete: o painel não altera assinaturas na VTEX.
          </p>

          {erro && (
            <div className="mt-3">
              <FormError>{erro}</FormError>
            </div>
          )}

          {podePublicar ? (
            <>
              <button
                type="submit"
                disabled={!pronto || pendente || recalculando}
                className="mt-[14px] inline-flex h-11 w-full cursor-pointer items-center justify-center rounded-full bg-verde text-[15px] font-semibold text-white transition hover:bg-[#00463a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde disabled:cursor-not-allowed disabled:bg-desabilitado disabled:text-desabilitado-texto"
              >
                {pendente ? "Enviando ao Iota.Hub…" : "Publicar versão"}
              </button>
              <p className="mt-[7px] text-center text-[13px] leading-[18.9px] text-texto-secundario" aria-live="polite">
                {pendente
                  ? "Não feche a página até terminar o envio."
                  : motivo.trim().length < 3
                    ? "Informe o motivo para publicar"
                    : "Tudo pronto para publicar"}
              </p>
            </>
          ) : (
            <p className="mt-[14px] text-[14px] leading-[20.3px] text-grafite">
              As alterações já estão salvas. Quem publica é a Gestão ou um administrador: avise quando o rascunho estiver pronto.
            </p>
          )}

          <Link
            href="/publicacoes"
            className="mt-[22px] inline-flex h-11 w-full items-center justify-center rounded-full border border-grafite bg-white text-[15px] font-semibold text-grafite transition hover:bg-fundo-bloco focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde"
          >
            {podePublicar ? "Salvar e revisar depois" : "Voltar para publicações"}
          </Link>
          <button
            type="button"
            onClick={() => setDescartarAberto(true)}
            className="mt-[14px] inline-flex h-11 w-full cursor-pointer items-center justify-center rounded-full border border-erro bg-white text-[15px] font-semibold text-erro transition hover:bg-erro-claro focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-erro"
          >
            Descartar alterações
          </button>
        </form>
      </section>

      <Dialog
        open={descartarAberto}
        onClose={() => !descartando && setDescartarAberto(false)}
        title={`Descartar a v${publicacaoId}?`}
        description="O rascunho e as edições ligadas a ele são apagados. Nada é enviado para a loja. Não dá para desfazer."
      >
        {erroDescartar && (
          <div className="mb-4">
            <FormError>{erroDescartar}</FormError>
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2.5">
          <button type="button" className={pillClass("neutro")} onClick={() => setDescartarAberto(false)} disabled={descartando}>
            Cancelar
          </button>
          <button type="button" className={pillClass("perigo")} onClick={descartar} disabled={descartando}>
            {descartando ? "Descartando…" : "Descartar rascunho"}
          </button>
        </div>
      </Dialog>
    </>
  );
}
