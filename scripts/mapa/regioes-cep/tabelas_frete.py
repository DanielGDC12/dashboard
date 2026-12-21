"""
Tabelas de frete da VTEX → políticas de envio (UF + dia) e faixas de CEP.

Cada planilha é a tabela de frete de UMA política de envio, exportada da VTEX e
nomeada "<Dia> - <UF>.xls" (ex.: "Segunda-Feira - RJ.xls", "Quarta-Feira -SP.xls").
O dia e a UF saem do nome do arquivo; o ID da política sai de POLITICAS (lido no
admin da VTEX em 18/12/2026). Depois da carga, a rotina diária
(src/lib/frete/sincronizar-politicas.ts) relê janela e dia pela API de logística:
o dia que vale é o calculado (janela de envio + prazo), não o do nome.

Uso (a partir da raiz do repo):
    python3 scripts/mapa/regioes-cep/tabelas_frete.py [.dados/tabelas-frete]

Lê todas as planilhas .xls da pasta (sem subpastas) e gera:
  * `faixas-cep-vtex.csv` (versionado): tabela (ID da política), uf, dia, cep_inicio, cep_fim;
  * `relatorio-tabelas-frete.md` (versionado): relatório de qualidade de cada planilha;
  * `supabase/seeds/tabelas_frete_vtex.sql`: carga de `tabela_frete` e `tabela_frete_faixa_cep`.

O que o importador faz só do lado do painel (decisão de 18/12/2026: nada é
corrigido na VTEX): deduplica as linhas, junta faixas sobrepostas ou contíguas e
aponta no relatório as duplicadas, os CEPs fora da UF e as sobreposições.
Requer: pip install xlrd
"""
import csv
import re
import sys
import unicodedata
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

import xlrd

AQUI = Path(__file__).parent
RAIZ = AQUI.parents[2]

# dia_semana ISO-8601: 1 = segunda … 7 = domingo (igual ao DER).
DIAS = {"segunda": 1, "terca": 2, "quarta": 3, "quinta": 4, "sexta": 5, "sabado": 6, "domingo": 7}
NOME_DIA = {1: "Segunda", 2: "Terça", 3: "Quarta", 4: "Quinta", 5: "Sexta", 6: "Sábado", 7: "Domingo"}

# Faixa de CEP de cada UF (Correios).
FAIXA_UF = {"SP": (1_000_000, 19_999_999), "RJ": (20_000_000, 28_999_999)}

# Políticas de envio ativas, lidas no admin em 18/12/2026 (roadmap 14, tabela 1b).
# (UF, dia de entrega) → (ID da política, nome na VTEX, dia da janela de envio).
# Casar SEMPRE pelo ID exato: os IDs do RJ são quase iguais aos de SP.
POLITICAS = {
    ("SP", 1): ("1acc656", "Segunda-feira", 4),
    ("SP", 2): ("158ee71", "Terça", 5),
    ("SP", 3): ("11a93e5", "Quarta-feira", 1),
    ("SP", 4): ("112184c", "Quinta-feira", 2),
    ("SP", 5): ("1343abb", "Sexta", 3),
    ("RJ", 1): ("1acc65", "Segunda RJ", 4),
    ("RJ", 2): ("158ee7", "Terça RJ", 5),
    ("RJ", 3): ("11a93e", "Quarta RJ", 1),
    ("RJ", 4): ("112184b", "Quinta RJ", 2),
    ("RJ", 5): ("1c16cf8", "Sexta RJ", 3),
    ("RJ", 6): ("1e539e6", "Sábado RJ", 4),
}
JANELA = ("08:00", "23:59")

# Exceções conhecidas e mantidas (decisão de 18/12/2026): aparecem no relatório, não são removidas.
EXCECOES_CONHECIDAS = {"22793081": "CEP do RJ na tabela SP Sexta; fica como está na VTEX."}


def sem_acento(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def dia_uf_do_nome(stem: str) -> tuple[str, int]:
    """'Segunda-Feira - RJ' / 'Quarta-Feira -SP' / 'Sábado - RJ' → ('RJ', 1)."""
    m = re.fullmatch(r"\s*([a-z]+)(?:-feira)?\s*-\s*([a-z]{2})\s*", sem_acento(stem).lower())
    if not m or m.group(1) not in DIAS:
        raise ValueError(f"nome fora do padrão '<Dia> - <UF>': {stem!r}")
    return m.group(2).upper(), DIAS[m.group(1)]


def prazo_em_dias(timecost: str) -> float:
    """TimeCost da VTEX: '2.00:00:00' (d.hh:mm:ss) ou '12:00:00'."""
    m = re.fullmatch(r"(?:(\d+)\.)?(\d+):(\d+):(\d+)", str(timecost).strip())
    if not m:
        raise ValueError(f"TimeCost inesperado: {timecost!r}")
    d, h, mi, s = (int(x or 0) for x in m.groups())
    return d + (h * 3600 + mi * 60 + s) / 86400


def cep8(v) -> str:
    s = str(v).split(".")[0].strip()
    return s.zfill(8) if s.isdigit() else ""


@dataclass
class Tabela:
    arquivo: Path
    uf: str
    dia: int
    vtex_id: str
    nome: str
    janela_dia: int
    linhas: int = 0
    linhas_invalidas: int = 0
    duplicadas: int = 0              # linhas repetidas (mesma faixa)
    invertidas: int = 0              # início > fim (corrigidas)
    contidas: int = 0                # faixas inteiras dentro de outra da mesma planilha
    sobrepostas: int = 0             # faixas que cruzam outra sem estar contida
    fora_da_uf: list = field(default_factory=list)
    parametros: dict = field(default_factory=dict)   # coluna → Counter
    faixas: list = field(default_factory=list)       # únicas, ordenadas
    juntas: list = field(default_factory=list)       # sobrepostas/contíguas juntas

    def valor(self, col):
        return self.parametros[col].most_common(1)[0][0]


COLS_PARAM = ("AbsoluteMoneyCost", "TimeCost", "WeightStart", "WeightEnd", "PricePercent", "PriceByExtraWeight", "PolygonName")


def ler(arq: Path) -> Tabela:
    uf, dia = dia_uf_do_nome(arq.stem)
    if (uf, dia) not in POLITICAS:
        raise ValueError(f"{arq.name}: sem política de envio cadastrada para {uf} {NOME_DIA[dia]} (POLITICAS)")
    vtex_id, nome, janela_dia = POLITICAS[(uf, dia)]
    t = Tabela(arq, uf, dia, vtex_id, nome, janela_dia, parametros={c: Counter() for c in COLS_PARAM})

    folha = xlrd.open_workbook(str(arq)).sheet_by_index(0)
    cab = [str(c).strip() for c in folha.row_values(0)]
    idx = {c: cab.index(c) for c in ("ZipCodeStart", "ZipCodeEnd", *COLS_PARAM)}
    vistas = Counter()
    for r in range(1, folha.nrows):
        linha = folha.row_values(r)
        ini, fim = cep8(linha[idx["ZipCodeStart"]]), cep8(linha[idx["ZipCodeEnd"]])
        if not ini or not fim:
            t.linhas_invalidas += 1
            continue
        t.linhas += 1
        if ini > fim:
            t.invertidas += 1
            ini, fim = fim, ini
        vistas[(ini, fim)] += 1
        for c in COLS_PARAM:
            t.parametros[c][linha[idx[c]]] += 1

    t.duplicadas = sum(n - 1 for n in vistas.values())
    t.faixas = sorted(vistas)

    # Sobreposição interna (sobre as faixas únicas, já ordenadas por início).
    maior_fim = ""
    for a, b in t.faixas:
        if maior_fim and a <= maior_fim:
            if b <= maior_fim:
                t.contidas += 1
            else:
                t.sobrepostas += 1
        maior_fim = max(maior_fim, b)

    lo, hi = FAIXA_UF[uf]
    t.fora_da_uf = [(a, b) for a, b in t.faixas if int(b) < lo or int(a) > hi]

    # Junta sobrepostas e contíguas (fim + 1 = início).
    for a, b in t.faixas:
        if t.juntas and int(a) <= int(t.juntas[-1][1]) + 1:
            t.juntas[-1][1] = max(t.juntas[-1][1], b)
        else:
            t.juntas.append([a, b])
    t.juntas = [tuple(x) for x in t.juntas]
    return t


def ceps(faixas) -> int:
    return sum(int(b) - int(a) + 1 for a, b in faixas)


def intersecao(fa, fb):
    """Interseção de duas listas de faixas já juntas e ordenadas."""
    out, i, j = [], 0, 0
    while i < len(fa) and j < len(fb):
        a, b = max(int(fa[i][0]), int(fb[j][0])), min(int(fa[i][1]), int(fb[j][1]))
        if a <= b:
            out.append((f"{a:08d}", f"{b:08d}"))
        if int(fa[i][1]) < int(fb[j][1]):
            i += 1
        else:
            j += 1
    return out


def uniao(listas):
    todas = sorted((int(a), int(b)) for fx in listas for a, b in fx)
    out = []
    for a, b in todas:
        if out and a <= out[-1][1] + 1:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return [(f"{a:08d}", f"{b:08d}") for a, b in out]


def brl(v) -> str:
    return f"R$ {float(v):.2f}".replace(".", ",")


def num(n) -> str:
    """Milhar com ponto (pt-BR)."""
    return f"{int(n):,}".replace(",", ".")


def relatorio(tabelas: list[Tabela]) -> str:
    L = [
        "# Relatório de qualidade · tabelas de frete da VTEX",
        "",
        "Gerado por `scripts/mapa/regioes-cep/tabelas_frete.py`; não editar à mão.",
        "Nada disto é corrigido na VTEX (decisão de 18/12/2026): o importador só deduplica e junta faixas do lado do painel.",
        "",
        "## Por planilha",
        "",
        "| Planilha | Política | UF | Dia | Linhas | Duplicadas | Contidas | Sobrepostas | Invertidas | Faixas (juntas) | CEPs-8 | Valor | Prazo | Peso (g) |",
        "|---|---|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|---|",
    ]
    for t in tabelas:
        L.append(
            f"| {t.arquivo.name} | `{t.vtex_id}` {t.nome} | {t.uf} | {NOME_DIA[t.dia]} | {t.linhas} | {t.duplicadas} | {t.contidas} | "
            f"{t.sobrepostas} | {t.invertidas} | {len(t.juntas)} | {num(ceps(t.juntas))} | {brl(t.valor('AbsoluteMoneyCost'))} | "
            f"{prazo_em_dias(t.valor('TimeCost')):g} d | {num(t.valor('WeightStart'))}–{num(t.valor('WeightEnd'))} |"
        )

    L += ["", "## Avisos", ""]
    avisos = []
    for t in tabelas:
        for c, cont in t.parametros.items():
            if len(cont) > 1:
                avisos.append(f"- **{t.arquivo.name}**: `{c}` varia entre as linhas ({dict(cont)}); vale o mais comum.")
        if t.linhas_invalidas:
            avisos.append(f"- **{t.arquivo.name}**: {t.linhas_invalidas} linha(s) sem CEP válido, ignorada(s).")
        for a, b in t.fora_da_uf:
            nota = EXCECOES_CONHECIDAS.get(a) if a == b else None
            faixa = a if a == b else f"{a}–{b}"
            avisos.append(f"- **{t.arquivo.name}**: CEP fora de {t.uf}: `{faixa}`" + (f" (exceção conhecida: {nota})" if nota else ""))
    if tabelas:
        pesos = {f"{t.uf} {NOME_DIA[t.dia]}": int(t.valor("WeightEnd")) for t in tabelas}
        distintos = Counter(pesos.values())
        if len(distintos) > 1:
            comum = distintos.most_common(1)[0][0]
            fora = ", ".join(f"{k} ({num(v)} g)" for k, v in pesos.items() if v != comum)
            avisos.append(f"- Peso máximo diferente do padrão ({num(comum)} g): {fora}. Regra de negócio do cliente; o painel não mexe.")
    L += avisos or ["- Nenhum."]

    L += ["", "## CEPs em mais de uma UF", ""]
    por_uf = {}
    for t in tabelas:
        por_uf.setdefault(t.uf, []).append(t.juntas)
    ufs = sorted(por_uf)
    achou = False
    for i, ua in enumerate(ufs):
        for ub in ufs[i + 1 :]:
            for a, b in intersecao(uniao(por_uf[ua]), uniao(por_uf[ub])):
                achou = True
                quem = [f"{t.uf} {NOME_DIA[t.dia]}" for t in tabelas if intersecao(t.juntas, [(a, b)])]
                L.append(f"- `{a if a == b else f'{a}–{b}'}`: {', '.join(quem)}. No painel o CEP recebe só os dias da UF do seu município.")
    if not achou:
        L.append("- Nenhum.")

    L += ["", "## Dias por CEP-8 (intervalo numérico de CEP, não endereços)", "", "| UF | 1 dia | 2 dias | 3 dias | 4+ dias | União (CEPs-8) |", "|---|--:|--:|--:|--:|--:|"]
    for uf in ufs:
        eventos = Counter()
        for t in tabelas:
            if t.uf == uf:
                for a, b in t.juntas:
                    eventos[int(a)] += 1
                    eventos[int(b) + 1] -= 1
        por_n, n, ant = Counter(), 0, None
        for p in sorted(eventos):
            if ant is not None and n > 0:
                por_n[min(n, 4)] += p - ant
            n += eventos[p]
            ant = p
        tot = sum(por_n.values()) or 1
        pct = lambda k: f"{100 * por_n[k] / tot:.1f}%".replace(".", ",")
        L.append(f"| {uf} | {pct(1)} | {pct(2)} | {pct(3)} | {pct(4)} | {num(tot)} |")
    return "\n".join(L) + "\n"


def sql_txt(s) -> str:
    return "null" if s is None else "'" + str(s).replace("'", "''") + "'"


def seed(tabelas: list[Tabela]) -> str:
    S = [
        "-- Gerado por scripts/mapa/regioes-cep/tabelas_frete.py; não editar à mão.",
        "-- Políticas de envio (UF + dia) e faixas de CEP das tabelas de frete da VTEX. Reexecutável.",
        "-- Depois da primeira leitura pela API (sincronizado_em preenchido), janela, dia e nome",
        "-- ficam com o que a VTEX disse; o arquivo só atualiza faixas, valor, prazo e peso.",
        "begin;",
        "insert into public.tabela_frete (vtex_id, codigo, nome, arquivo, uf, dia_semana, janela_dia, janela_inicio, janela_fim,",
        "                                 sabado, prazo_dias, valor, peso_min_g, peso_max_g, ativa, importado_em) values",
    ]
    vals = []
    for t in tabelas:
        vals.append(
            f"  ({sql_txt(t.vtex_id)}, {sql_txt(t.vtex_id)}, {sql_txt(t.nome)}, {sql_txt(t.arquivo.name)}, {sql_txt(t.uf)}, {t.dia}, "
            f"{t.janela_dia}, {sql_txt(JANELA[0])}, {sql_txt(JANELA[1])}, {'true' if t.dia == 6 else 'false'}, "
            f"{prazo_em_dias(t.valor('TimeCost')):g}, {float(t.valor('AbsoluteMoneyCost')):.2f}, "
            f"{int(t.valor('WeightStart'))}, {int(t.valor('WeightEnd'))}, true, now())"
        )
    S.append(",\n".join(vals))
    S += [
        "on conflict (vtex_id) do update set",
        "  codigo = excluded.codigo, arquivo = excluded.arquivo, uf = excluded.uf,",
        "  prazo_dias = excluded.prazo_dias, valor = excluded.valor,",
        "  peso_min_g = excluded.peso_min_g, peso_max_g = excluded.peso_max_g, importado_em = excluded.importado_em,",
    ]
    S.append(",\n".join(
        f"  {c} = case when public.tabela_frete.sincronizado_em is null then excluded.{c} else public.tabela_frete.{c} end"
        for c in ("nome", "dia_semana", "janela_dia", "janela_inicio", "janela_fim", "sabado", "ativa")
    ) + ";")
    ids = ", ".join(sql_txt(t.vtex_id) for t in tabelas)
    S += [
        "delete from public.tabela_frete_faixa_cep f using public.tabela_frete t",
        f"  where t.id = f.tabela_frete_id and t.vtex_id in ({ids});",
    ]
    linhas = [(t.vtex_id, a, b) for t in tabelas for a, b in t.juntas]
    for i in range(0, len(linhas), 1000):
        bloco = linhas[i : i + 1000]
        S.append("insert into public.tabela_frete_faixa_cep (tabela_frete_id, cep_inicio, cep_fim)")
        S.append("select t.id, v.ini, v.fim from (values")
        S.append(",\n".join(f"  ({sql_txt(c)}, {sql_txt(a)}, {sql_txt(b)})" for c, a, b in bloco))
        S.append(") as v(vtex_id, ini, fim) join public.tabela_frete t on t.vtex_id = v.vtex_id;")
    S.append("-- CEP × política das ruas do cadastro (migration 20261222120000); sem ela, ignora.")
    S.append("do $$ begin")
    S.append("  if to_regprocedure('public.atualizar_cep_politica()') is not null then perform public.atualizar_cep_politica(); end if;")
    S.append("end $$;")
    S.append("commit;")
    return "\n".join(S) + "\n"


def main(pasta: Path) -> None:
    arquivos = sorted(pasta.glob("*.xls"))
    if not arquivos:
        sys.exit(f"nenhuma planilha .xls em {pasta}")
    tabelas = sorted((ler(a) for a in arquivos), key=lambda t: (t.uf, t.dia))
    repetidas = Counter((t.uf, t.dia) for t in tabelas)
    if any(n > 1 for n in repetidas.values()):
        sys.exit(f"mais de uma planilha para o mesmo UF + dia: {[k for k, n in repetidas.items() if n > 1]}")

    for t in tabelas:
        print(f"{t.uf} {NOME_DIA[t.dia]:<8} {t.vtex_id:<8} {t.linhas:>5} linhas → {len(t.faixas):>5} únicas → {len(t.juntas):>5} juntas")

    with open(AQUI / "faixas-cep-vtex.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["tabela", "uf", "dia", "cep_inicio", "cep_fim"])
        w.writerows((t.vtex_id, t.uf, t.dia, a, b) for t in tabelas for a, b in t.juntas)
    (AQUI / "relatorio-tabelas-frete.md").write_text(relatorio(tabelas), encoding="utf-8")
    (RAIZ / "supabase" / "seeds" / "tabelas_frete_vtex.sql").write_text(seed(tabelas), encoding="utf-8")
    total = sum(len(t.juntas) for t in tabelas)
    print(f"{len(tabelas)} políticas, {total} faixas → faixas-cep-vtex.csv, relatorio-tabelas-frete.md e supabase/seeds/tabelas_frete_vtex.sql")


if __name__ == "__main__":
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else RAIZ / ".dados" / "tabelas-frete")
