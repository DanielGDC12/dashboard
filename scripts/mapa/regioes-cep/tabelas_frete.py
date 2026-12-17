"""
CEPs de entrega — a partir das tabelas de frete exportadas da VTEX
(planilhas .xls com as colunas ZipCodeStart/ZipCodeEnd; o nome do arquivo é o código).

Uso (a partir da raiz do repo):
    python3 scripts/mapa/regioes-cep/tabelas_frete.py [.dados/tabelas-frete]

Lê todas as planilhas da pasta e gera:
  * `faixas-cep-vtex.csv` (versionado): tabela, cep_inicio, cep_fim — fonte do mapa;
  * `supabase/seeds/tabelas_frete_vtex.sql`: carga de `tabela_frete` e `tabela_frete_faixa_cep`.
Requer: pip install xlrd
"""
import csv
import sys
from pathlib import Path

import xlrd

AQUI = Path(__file__).parent
RAIZ = AQUI.parents[2]


def ler_planilha(caminho: Path) -> list[tuple[str, str]]:
    folha = xlrd.open_workbook(str(caminho)).sheet_by_index(0)
    cab = [str(c).strip() for c in folha.row_values(0)]
    i_ini, i_fim = cab.index("ZipCodeStart"), cab.index("ZipCodeEnd")
    faixas = []
    for r in range(1, folha.nrows):
        linha = folha.row_values(r)
        ini, fim = (str(linha[i]).split(".")[0].strip().zfill(8) for i in (i_ini, i_fim))
        if ini.isdigit() and fim.isdigit():
            faixas.append((min(ini, fim), max(ini, fim)))
    return sorted(set(faixas))


def sql_txt(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


def main(pasta: Path) -> None:
    arquivos = sorted(pasta.glob("*.xls"))
    if not arquivos:
        sys.exit(f"nenhuma planilha .xls em {pasta}")
    linhas: list[tuple[str, str, str]] = []
    for arq in arquivos:
        faixas = ler_planilha(arq)
        print(f"{arq.stem}: {len(faixas)} faixas")
        linhas += [(arq.stem, a, b) for a, b in faixas]

    with open(AQUI / "faixas-cep-vtex.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["tabela", "cep_inicio", "cep_fim"])
        w.writerows(linhas)

    sql = [
        "-- Gerado por scripts/mapa/regioes-cep/tabelas_frete.py — não editar à mão.",
        "-- CEPs de entrega: faixas das tabelas de frete exportadas da VTEX. Reexecutável.",
        "begin;",
        "truncate public.tabela_frete_faixa_cep, public.tabela_frete restart identity cascade;",
        "insert into public.tabela_frete (codigo, arquivo) values",
        ",\n".join(f"  ({sql_txt(a.stem)}, {sql_txt(a.name)})" for a in arquivos) + ";",
    ]
    for i in range(0, len(linhas), 1000):
        bloco = linhas[i : i + 1000]
        sql.append("insert into public.tabela_frete_faixa_cep (tabela_frete_id, cep_inicio, cep_fim)")
        sql.append("select t.id, v.ini, v.fim from (values")
        sql.append(",\n".join(f"  ({sql_txt(c)}, {sql_txt(a)}, {sql_txt(b)})" for c, a, b in bloco))
        sql.append(") as v(codigo, ini, fim) join public.tabela_frete t on t.codigo = v.codigo;")
    sql.append("commit;")
    (RAIZ / "supabase" / "seeds" / "tabelas_frete_vtex.sql").write_text("\n".join(sql) + "\n", encoding="utf-8")
    print(f"{len(linhas)} faixas → faixas-cep-vtex.csv e supabase/seeds/tabelas_frete_vtex.sql")


if __name__ == "__main__":
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else RAIZ / ".dados" / "tabelas-frete")
