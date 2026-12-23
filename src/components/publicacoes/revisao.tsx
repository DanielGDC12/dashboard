import Link from "next/link";
import { diaCurto, fmt, formatCep, plural } from "@/lib/territorio/status";
import type { AssinaturaView, FiltroAssinatura, ItemView, Revisao } from "@/lib/publicacoes/data";
import { DownloadIcon } from "@/components/territorio/icons";
import { EmBreveButton } from "@/components/territorio/ui";
import { AlertaIcon, PessoasIcon } from "./icons";
import { DesfazerItem } from "./desfazer";
import { Card, ChipLink, FREQUENCIA, Mudanca, Tag, ddMM, dataCurta, listaDias } from "./ui";

/* Blocos da tela 05 · Revisão e publicação (Server Components). */

export function ImpactoTag({ impacto }: { impacto: ItemView["impacto"] }) {
  const tags = [
    impacto.MUDA_DIA > 0 && <Tag key="m" tom="limao">{plural(impacto.MUDA_DIA, "muda de dia", "mudam de dia")}</Tag>,
    impacto.PULA > 0 && <Tag key="p" tom="erro">{plural(impacto.PULA, "perde entrega", "perdem entrega")}</Tag>,
    impacto.DUPLICA > 0 && <Tag key="d" tom="atencao">{plural(impacto.DUPLICA, "entrega dupla", "entregas duplas")}</Tag>,
  ].filter(Boolean);
  return tags.length ? <span className="flex flex-wrap justify-end gap-1.5">{tags}</span> : <Tag tom="outline">Sem impacto</Tag>;
}

/** No lugar do painel de publicação, para quem só consulta (Atendimento). */
export function RevisaoSomenteConsulta({ vigencia }: { vigencia: string }) {
  return (
    <Card id="somente-consulta" titulo="Somente consulta">
      <p className="text-[14px] leading-[20.3px] text-grafite">
        Este rascunho ainda não foi publicado. Data prevista para passar a valer: <strong className="font-bold">{dataCurta(vigencia)}</strong>.
      </p>
      <p className="mt-2 text-[14px] leading-[20.3px] text-texto-secundario">
        Para mudar algo, fale com a Gestão ou a Logística.
      </p>
    </Card>
  );
}

/** Linha "Dias: ~~Ter~~ → Qui" ou "Área: ~~Liberada~~ → Fechada". */
export function LinhaMudanca({ item }: { item: ItemView }) {
  if (item.acao === "DIAS")
    return (
      <span className="inline-flex flex-wrap gap-x-1.5 text-[15px] leading-[21.8px] text-grafite">
        Dias: <Mudanca antes={listaDias(item.antes.dias)} depois={listaDias(item.depois.dias)} tom={item.propria ? "azul" : "verde"} />
        {item.propria && <span className="text-[13px] text-[#2F6FA8]">regra própria</span>}
        {item.segueCidade && <span className="text-[13px] text-texto-secundario">volta a seguir a cidade</span>}
      </span>
    );
  return (
    <span className="inline-flex flex-wrap gap-x-1.5 text-[15px] leading-[21.8px] text-grafite">
      Área:{" "}
      <Mudanca
        antes={item.antes.ativa ? "Liberada" : "Fechada"}
        depois={item.depois.ativa ? "Liberada" : "Fechada"}
        tom={item.depois.ativa ? "verde" : "erro"}
      />
    </span>
  );
}

function sufixo(item: ItemView) {
  if (item.nivel === "BAIRRO" && item.acao === "DIAS") return ` · ${plural(item.ruasSeguem, "rua segue o bairro", "ruas seguem o bairro")}`;
  if (item.nivel === "BAIRRO") return ` · bairro (${plural(item.ceps.length, "rua", "ruas")})`;
  if (item.nivel === "CIDADE" && item.acao === "DIAS") return ` · ${plural(item.ruasSeguem, "rua segue a cidade", "ruas seguem a cidade")}`;
  if (item.nivel === "CIDADE") return " · cidade inteira";
  return item.cep ? ` · ${formatCep(item.cep)}` : "";
}

export function AlteracoesPendentes({ itens, podeEditar }: { itens: ItemView[]; podeEditar: boolean }) {
  return (
    <Card
      id="alteracoes"
      titulo="Alterações pendentes"
      acao={<span className="pt-0.5 text-[14px] leading-[20.3px] text-texto-secundario">{plural(itens.length, "item", "itens")}</span>}
    >
      <ul className="flex flex-col gap-[14px]">
        {itens.map((item) => (
          <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 rounded-[8px] border border-cinza px-4 py-[14px]">
            <div className="min-w-0 flex-1">
              <p className="text-[13px] leading-[18.9px] text-texto-secundario">{[item.cidade, ...item.caminho].join(" › ")}</p>
              <p className="mt-[3px] text-[16px] leading-[23.2px] text-grafite">
                <strong className="font-bold">{item.nome}</strong>
                <span className="text-texto-secundario">{sufixo(item)}</span>
              </p>
              <p className="mt-1">
                <LinhaMudanca item={item} />
              </p>
            </div>
            <div className="flex flex-col items-end gap-[9px]">
              <ImpactoTag impacto={item.impacto} />
              {podeEditar && <DesfazerItem itemId={item.id} nome={item.nome} />}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function EntregasPorDia({ antes, depois }: { antes: number[]; depois: number[] }) {
  const dias = [1, 2, 3, 4, 5, 6, 7].filter((d) => antes[d - 1] > 0 || depois[d - 1] > 0 || d < 7);
  const max = Math.max(1, ...antes, ...depois);
  const altura = (n: number) => `${Math.max(n > 0 ? 3 : 0, Math.round((n / max) * 186))}px`;
  return (
    <Card
      id="entregas-dia"
      titulo="Entregas por dia · antes × depois"
      acao={
        <span className="flex items-center gap-4 pt-1 text-[12.5px] font-semibold leading-[18.1px] text-grafite">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-3 rounded-[3px] bg-[#D9D9D9]" />
            Antes
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-3 rounded-[3px] bg-verde" />
            Depois
          </span>
        </span>
      }
    >
      <p className="flex items-center gap-2.5 rounded-[6px] border border-[#EADFA3] bg-atencao-claro px-4 py-[14px] text-[14px] leading-[20.3px] text-grafite">
        <span className="grid size-5 shrink-0 place-items-center rounded-full bg-atencao text-grafite">
          <AlertaIcon />
        </span>
        <span>
          Assinaturas ativas das cidades afetadas, pelo dia de entrega.{" "}
          <span className="text-texto-secundario">Capacidade por cidade ainda não existe no DER.</span>
        </span>
      </p>

      <div
        role="img"
        aria-label={dias.map((d) => `${diaCurto(d)}: ${antes[d - 1]} antes, ${depois[d - 1]} depois`).join("; ")}
        className="mt-[14px] flex h-[230px] items-end justify-around border-b border-borda px-2"
      >
        {dias.map((d) => {
          const a = antes[d - 1];
          const b = depois[d - 1];
          return (
            <div key={d} className="flex items-end gap-1">
              <span className="w-[25px] rounded-t-[4px] bg-[#D9D9D9]" style={{ height: altura(a) }} />
              <span className={`w-[25px] rounded-t-[4px] ${b > a ? "bg-verde" : b < a ? "bg-verde/70" : "bg-verde"}`} style={{ height: altura(b) }} />
            </div>
          );
        })}
      </div>
      <div className="mt-[14px] flex justify-around px-2 text-center text-[13px] leading-[18.9px]">
        {dias.map((d) => {
          const a = antes[d - 1];
          const b = depois[d - 1];
          return (
            <div key={d} className="min-w-[54px]">
              <p className="font-bold text-grafite">{diaCurto(d)}</p>
              <p className={a !== b ? "font-bold text-grafite" : "text-texto-secundario"}>{a !== b ? `${fmt(a)} → ${fmt(b)}` : fmt(a)}</p>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function DiaCelula({ a }: { a: AssinaturaView }) {
  if (a.tipo === "PULA")
    return (
      <span className="flex flex-col leading-[20.3px]">
        <s className="text-desabilitado-texto">{a.diaAntes ? diaCurto(a.diaAntes) : "—"}</s>
        <strong className="font-bold text-erro">sem entrega</strong>
      </span>
    );
  if (a.tipo === "DUPLICA")
    return (
      <span className="flex flex-col leading-[20.3px]">
        <span className="text-grafite">{a.diaAntes ? diaCurto(a.diaAntes) : "—"}</span>
        <strong className="font-bold text-atencao-texto">+ {a.diaNovo ? diaCurto(a.diaNovo) : "?"}</strong>
      </span>
    );
  return (
    <Mudanca antes={a.diaAntes ? diaCurto(a.diaAntes) : "—"} depois={a.diaNovo ? diaCurto(a.diaNovo) : "—"} />
  );
}

function hrefAssinaturas(filtro: FiltroAssinatura, pagina = 1) {
  const p = new URLSearchParams();
  if (filtro !== "todas") p.set("f", filtro);
  if (pagina > 1) p.set("p", String(pagina));
  const q = p.toString();
  return `/publicacoes/revisao${q ? `?${q}` : ""}#assinaturas`;
}

function paginas(atual: number, total: number): (number | "…")[] {
  if (total <= 5) return Array.from({ length: total }, (_, i) => i + 1);
  const set = new Set([1, total, atual - 1, atual, atual + 1].filter((n) => n >= 1 && n <= total));
  const lista = [...set].sort((a, b) => a - b);
  const out: (number | "…")[] = [];
  lista.forEach((n, i) => {
    if (i && n - lista[i - 1] > 1) out.push("…");
    out.push(n);
  });
  return out;
}

export function AssinaturasImpactadas({ r, filtro }: { r: Revisao; filtro: FiltroAssinatura }) {
  const { linhas, total, pagina, totalPaginas } = r.assinaturas;
  const de = total ? (pagina - 1) * 10 + 1 : 0;
  const opcoes: { key: FiltroAssinatura; label: string; count: number }[] = [
    { key: "todas", label: "Todas", count: r.impacto.total },
    { key: "muda", label: "Mudam de dia", count: r.impacto.MUDA_DIA },
    { key: "pula", label: "Perdem entrega", count: r.impacto.PULA },
    ...(r.impacto.DUPLICA ? [{ key: "duplica" as const, label: "Entrega dupla", count: r.impacto.DUPLICA }] : []),
  ];
  return (
    <Card
      id="assinaturas"
      titulo="Assinaturas impactadas"
      subtitulo="Só consulta: ajustes nas assinaturas são feitos na VTEX"
      acao={
        <EmBreveButton variant="escuro-outline">
          <DownloadIcon />
          Exportar planilha (.xlsx)
        </EmBreveButton>
      }
    >
      {!r.analise ? (
        <p className="rounded-[8px] bg-fundo-bloco px-4 py-6 text-center text-[14px] text-texto-secundario">
          A análise de impacto desta versão ainda não foi gerada.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {opcoes.map((o) => (
              <ChipLink key={o.key} href={hrefAssinaturas(o.key)} ativo={filtro === o.key} label={o.label} count={o.count} />
            ))}
          </div>
          <div className="-mx-6 mt-[14px] overflow-x-auto px-6">
            <table className="w-full min-w-[520px] border-separate border-spacing-0 text-left">
              <thead>
                <tr>
                  {["Assinatura", "Rua · CEP", "Dia", "Próxima"].map((c) => (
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
                {linhas.map((a) => (
                  <tr key={a.id}>
                    <td className="border-b border-[#EFEFEF] py-[14px] pl-[18px] pr-3 align-middle">
                      <p className="font-mono text-[12.5px] font-medium leading-[18.1px] text-grafite">#{a.codigo}</p>
                      <p className="text-[13px] leading-[18.9px] text-texto-secundario">{FREQUENCIA[a.frequencia] ?? a.frequencia}</p>
                    </td>
                    <td className="border-b border-[#EFEFEF] px-3 py-[11px] align-middle text-[14px] leading-[20.3px]">
                      <p className="text-grafite">{a.rua}</p>
                      <p className="font-mono text-[12.5px] font-medium leading-[18.1px] text-texto-secundario">{formatCep(a.cep)}</p>
                    </td>
                    <td className="border-b border-[#EFEFEF] px-3 align-middle text-[14px] leading-[20.3px]">
                      <DiaCelula a={a} />
                    </td>
                    <td className="border-b border-[#EFEFEF] px-3 align-middle text-[14px] leading-[20.3px] text-grafite">
                      {a.tipo === "PULA" ? (
                        <Tag tom="erro">{a.ultima ? `última ${ddMM(a.ultima)}` : "sem próxima"}</Tag>
                      ) : (
                        dataCurta(a.proxima)
                      )}
                    </td>
                  </tr>
                ))}
                {!linhas.length && (
                  <tr>
                    <td colSpan={4} className="py-10 text-center text-[14px] text-texto-secundario">
                      Nenhuma assinatura neste filtro.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {total > 0 && (
            <nav aria-label="Páginas de assinaturas" className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-[14px] leading-[20.3px] text-texto-secundario">
                {de}–{de + linhas.length - 1} de {fmt(total)}
              </p>
              <span className="flex items-center gap-1.5">
                <PagLink href={pagina > 1 ? hrefAssinaturas(filtro, pagina - 1) : null} label="Página anterior">
                  ‹
                </PagLink>
                {paginas(pagina, totalPaginas).map((n, i) =>
                  n === "…" ? (
                    <span key={`e${i}`} className="px-1 text-[14px] text-texto-secundario">
                      …
                    </span>
                  ) : n === pagina ? (
                    <span key={n} aria-current="page" className="grid h-6 min-w-[30px] place-items-center rounded-full bg-verde px-2 text-[13px] font-semibold text-white">
                      {n}
                    </span>
                  ) : (
                    <Link key={n} href={hrefAssinaturas(filtro, n)} scroll={false} className="px-1 text-[14px] text-texto-secundario hover:text-grafite">
                      {n}
                    </Link>
                  ),
                )}
                <PagLink href={pagina < totalPaginas ? hrefAssinaturas(filtro, pagina + 1) : null} label="Próxima página">
                  ›
                </PagLink>
              </span>
            </nav>
          )}
        </>
      )}
    </Card>
  );
}

function PagLink({ href, label, children }: { href: string | null; label: string; children: React.ReactNode }) {
  const cls = "grid h-[34px] w-[38px] place-items-center rounded-full border border-borda-forte bg-white text-[14px] font-semibold text-grafite";
  return href ? (
    <Link href={href} scroll={false} aria-label={label} className={`${cls} hover:bg-fundo-bloco`}>
      {children}
    </Link>
  ) : (
    <span aria-disabled className={`${cls} opacity-40`}>
      {children}
    </span>
  );
}

export function ImpactoAssinantes({ r }: { r: Revisao }) {
  const { antes, depois } = r.impacto.porDia;
  const deltas = [1, 2, 3, 4, 5, 6, 7].map((d) => ({ d, n: depois[d - 1] - antes[d - 1] })).filter((x) => x.n !== 0);
  return (
    <Card id="impacto" titulo="Impacto nos assinantes" icone={<PessoasIcon />}>
      <div className="rounded-r-[6px] rounded-l-[2px] border-l-4 border-limao bg-limao-claro px-4 py-[13px]">
        <p className="text-[14px] font-semibold leading-[20.3px] text-[#3F4A00]">Assinaturas impactadas</p>
        <p className="text-[32px] font-extrabold leading-[35.2px] text-grafite">{r.analise ? fmt(r.impacto.total) : "—"}</p>
      </div>
      <div className="mt-[14px] grid grid-cols-2 gap-2.5">
        <div className="rounded-[8px] bg-fundo-bloco px-4 py-4">
          <p className="text-[13px] leading-[18.9px] text-texto-secundario">Mudam de dia</p>
          <p className="text-[22px] font-bold leading-[31.9px] text-grafite">{fmt(r.impacto.MUDA_DIA)}</p>
        </div>
        <div className="rounded-[8px] bg-fundo-bloco px-4 py-4">
          <p className="text-[13px] leading-[18.9px] text-texto-secundario">Perdem entrega</p>
          <p className="text-[22px] font-bold leading-[31.9px] text-erro">{fmt(r.impacto.PULA)}</p>
        </div>
        {r.impacto.DUPLICA > 0 && (
          <div className="col-span-2 rounded-[8px] bg-fundo-bloco px-4 py-4">
            <p className="text-[13px] leading-[18.9px] text-texto-secundario">Recebem entrega dupla</p>
            <p className="text-[22px] font-bold leading-[31.9px] text-atencao-texto">{fmt(r.impacto.DUPLICA)}</p>
          </div>
        )}
      </div>
      {deltas.length > 0 && (
        <div className="mt-[14px] flex flex-wrap gap-1.5">
          {deltas.map((x) => (
            <Tag key={x.d} tom={x.n > 0 ? "solido" : "outline"}>
              {diaCurto(x.d)} {x.n > 0 ? "+" : "−"}
              {fmt(Math.abs(x.n))}
            </Tag>
          ))}
        </div>
      )}
      {!r.analise && <p className="mt-3 text-[13px] leading-[18.9px] text-texto-secundario">Sem análise de impacto para esta versão.</p>}
    </Card>
  );
}
