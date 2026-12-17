"""
Ruas e CEPs reais para o seed fictício (bairros de São Paulo e Guarulhos do gen_seed.py),
tirados do CNEFE 2022 (IBGE). Para cada bairro: as ruas com mais endereços e o CEP-8
mais comum de cada uma. Também resolve o CEP das ruas fixas de Pinheiros.

Uso (raiz do repo; lê os zips em streaming). Serve o zip do estado (35_SP.zip) ou os
dos municípios (CSV/Municipio/35_SP/3550308_SAO_PAULO.zip e 3518800_GUARULHOS.zip):
    python3 supabase/seeds/extrair_ruas_reais.py <zip> [<zip> ...]

Saída: supabase/seeds/ruas_reais.json  {"<cidade>|<bairro>": [[logradouro, cep], ...]}
"""
import io
import json
import sys
import unicodedata
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

AQUI = Path(__file__).parent

MUNICIPIOS = {3550308: "São Paulo", 3518800: "Guarulhos"}
ALVOS = {
    "São Paulo": ["Pinheiros", "Vila Madalena", "Perdizes", "Butantã", "Lapa", "Alto de Pinheiros", "Moema",
                  "Vila Mariana", "Itaim Bibi", "Brooklin", "Campo Belo", "Saúde", "Bela Vista", "Consolação",
                  "República", "Liberdade", "Santana", "Tucuruvi", "Tatuapé", "Mooca", "Vila Formosa"],
    "Guarulhos": ["Centro", "Vila Galvão"],
}
POR_BAIRRO = 20
PEQUENAS = {"DE", "DA", "DO", "DOS", "DAS", "E", "D"}
# O CNEFE vem sem acento: devolve os mais comuns nos nomes de rua
ACENTOS = {
    "Sao": "São", "Jose": "José", "Joao": "João", "Antonio": "Antônio", "Conceicao": "Conceição",
    "Italo": "Ítalo", "Timoteo": "Timóteo", "Canario": "Canário", "Araujo": "Araújo", "Butanta": "Butantã",
    "Lucio": "Lúcio", "Inacio": "Inácio", "Vitoria": "Vitória", "Gloria": "Glória", "Luis": "Luís",
    "Fabio": "Fábio", "Julio": "Júlio", "Marilia": "Marília", "Cecilia": "Cecília", "Patricio": "Patrício",
    "Eugenio": "Eugênio", "Brasilia": "Brasília", "Paraiso": "Paraíso", "Indio": "Índio", "Ibirapuera": "Ibirapuera",
    "Sebastiao": "Sebastião", "Estevao": "Estêvão", "Simao": "Simão", "Abraao": "Abraão", "Gaviao": "Gavião",
    "Pavao": "Pavão", "Joaquim": "Joaquim", "Lacerda": "Lacerda", "Marques": "Marquês", "Barao": "Barão",
    "Visconde": "Visconde", "Grao": "Grão", "Republica": "República", "Liberdade": "Liberdade", "Uniao": "União",
    "Tamandare": "Tamandaré", "Itapetininga": "Itapetininga", "Pacaembu": "Pacaembu", "Iguatemi": "Iguatemi",
    "Graca": "Graça", "Franca": "França", "Lourenco": "Lourenço", "Acucar": "Açúcar", "Conego": "Cônego",
    "Pio": "Pio", "Monsenhor": "Monsenhor", "Doutor": "Doutor", "Andre": "André", "Ines": "Inês",
}


def norm(t: str) -> str:
    t = unicodedata.normalize("NFKD", t.strip().upper())
    return " ".join("".join(c for c in t if not unicodedata.combining(c)).split())


def titulo(t: str) -> str:
    palavras = t.split()
    out = []
    for i, p in enumerate(palavras):
        w = p.lower() if i and p in PEQUENAS else p.capitalize()
        out.append(ACENTOS.get(w, w))
    return " ".join(out)


def ler_csv(z, nome_csv, alvos, cont) -> None:
    with z.open(nome_csv) as f:
        texto = io.TextIOWrapper(f, encoding="latin-1", newline="")
        cab = texto.readline().rstrip("\r\n").split(";")
        ix = {k: cab.index(k) for k in ("COD_MUNICIPIO", "CEP", "DSC_LOCALIDADE", "NOM_TIPO_SEGLOGR", "NOM_TITULO_SEGLOGR", "NOM_SEGLOGR")}
        ult = max(ix.values())
        for linha in texto:
            c = linha.split(";", ult + 1)
            mun = MUNICIPIOS.get(int(c[ix["COD_MUNICIPIO"]]))
            if not mun:
                continue
            loc = norm(c[ix["DSC_LOCALIDADE"]])
            if (mun, loc) not in alvos:
                continue
            nome = norm(" ".join(x for x in (c[ix["NOM_TIPO_SEGLOGR"]], c[ix["NOM_TITULO_SEGLOGR"]], c[ix["NOM_SEGLOGR"]]) if x))
            cep = c[ix["CEP"]]
            if nome and len(cep) == 8:
                cont[(mun, loc)][(nome, cep)] += 1


def main(zips: list[str]) -> None:
    alvos = {(m, norm(b)) for m, bs in ALVOS.items() for b in bs}
    cont = defaultdict(Counter)  # (municipio, localidade) -> Counter((logradouro, cep))
    for zip_path in zips:
        z = zipfile.ZipFile(zip_path)
        for nome_csv in z.namelist():
            if nome_csv.lower().endswith(".csv"):
                ler_csv(z, nome_csv, alvos, cont)

    saida = {}
    for mun, bairros in ALVOS.items():
        for b in bairros:
            por_rua = defaultdict(Counter)
            prefixos = Counter()
            for (nome, cep), n in cont[(mun, norm(b))].items():
                por_rua[nome][cep] += n
                prefixos[cep[:3]] += n
            # CEP-3 dominante do bairro: descarta endereços com CEP de outra região (ruído do CNEFE)
            pref = prefixos.most_common(1)[0][0]

            def cep_da_rua(ceps: Counter) -> str | None:
                bons = Counter({c: n for c, n in ceps.items() if c.startswith(pref)})
                return bons.most_common(1)[0][0] if bons else None

            ruas = [(nome, cep_da_rua(ceps), sum(ceps.values())) for nome, ceps in por_rua.items()]
            ruas = sorted((r for r in ruas if r[1]), key=lambda r: -r[2])
            saida[f"{mun}|{b}"] = [[titulo(nome), cep] for nome, cep, _ in ruas[:POR_BAIRRO]]
            if b == "Pinheiros":  # índice para casar as ruas fixas de Pinheiros no gen_seed.py
                saida[f"{mun}|{b}|indice"] = {nome: cep for nome, cep, _ in ruas}
            print(f"{mun} · {b}: {len(por_rua)} ruas")
    (AQUI / "ruas_reais.json").write_text(json.dumps(saida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("salvo em", AQUI / "ruas_reais.json")


if __name__ == "__main__":
    main(sys.argv[1:])
