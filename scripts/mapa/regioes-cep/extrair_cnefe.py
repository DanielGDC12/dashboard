"""
Etapa 1 — lê o CNEFE 2022 (zip do IBGE em streaming, .csv ou .csv.gz) e agrega
os endereços dos municípios de uma região do mapa (regioes.py).

Uso (a partir da raiz do repo):
    python3 scripts/mapa/regioes-cep/extrair_cnefe.py <caminho/35_SP.zip>
    python3 scripts/mapa/regioes-cep/extrair_cnefe.py --regiao rj <Rio.csv> <Niteroi.csv> <Sao_Goncalo.csv>

Saída (.dados/cnefe-<regiao>.pkl, poucos MB): agregados por CEP-8, por célula H3 × CEP-5,
por município e por localidade (bairro). Leva alguns minutos (~25 mi linhas).
Requer: pip install h3
"""
import argparse
import gzip
import io
import pickle
import time
import unicodedata
import zipfile
from collections import defaultdict
from contextlib import contextmanager

import h3

from regioes import REGIOES

H3_RES = 10  # ~0,015 km² por célula (aresta ~66 m)


def norm(txt: str) -> str:
    t = unicodedata.normalize("NFKD", txt.strip().upper())
    return "".join(c for c in t if not unicodedata.combining(c))


@contextmanager
def abrir(caminho: str):
    """CSV do CNEFE em texto (latin-1), dentro de um .zip, .gz ou solto."""
    if caminho.lower().endswith(".zip"):
        with zipfile.ZipFile(caminho) as z, z.open(z.namelist()[0]) as f:
            yield io.TextIOWrapper(f, encoding="latin-1", newline="")
    elif caminho.lower().endswith(".gz"):
        with gzip.open(caminho, "rt", encoding="latin-1", newline="") as f:
            yield f
    else:
        with open(caminho, encoding="latin-1", newline="") as f:
            yield f


def main(regiao: str, entradas: list[str], saida: str) -> None:
    municipios = set(REGIOES[regiao].municipios)
    cep8 = defaultdict(lambda: [0, 0.0, 0.0, 0])  # n, soma_lat, soma_lon, mun
    celula = defaultdict(int)  # (h3, cep5) -> n
    mun = defaultdict(lambda: [0, 0.0, 0.0, 90.0, 180.0, -90.0, -180.0])
    local = defaultdict(lambda: [0, 0.0, 0.0])  # (mun, localidade) -> n, lat, lon

    t0 = time.time()
    lidas = usadas = 0
    for entrada in entradas:
        with abrir(entrada) as texto:
            cab = texto.readline().rstrip("\r\n").split(";")
            i_mun, i_cep, i_loc = cab.index("COD_MUNICIPIO"), cab.index("CEP"), cab.index("DSC_LOCALIDADE")
            i_lat, i_lon, i_nv = cab.index("LATITUDE"), cab.index("LONGITUDE"), cab.index("NV_GEO_COORD")
            for linha in texto:
                lidas += 1
                if lidas % 2_000_000 == 0:
                    print(f"{lidas:>12,} linhas · {usadas:,} na região · {time.time() - t0:.0f}s", flush=True)
                c = linha.rstrip("\r\n").split(";", i_nv + 1)
                m = int(c[i_mun])
                if m not in municipios:
                    continue
                cep = c[i_cep]
                if len(cep) != 8 or not c[i_lat]:
                    continue
                lat, lon = float(c[i_lat]), float(c[i_lon])
                usadas += 1
                a = cep8[cep]
                a[0] += 1; a[1] += lat; a[2] += lon; a[3] = m
                b = mun[m]
                b[0] += 1; b[1] += lat; b[2] += lon
                b[3] = min(b[3], lat); b[4] = min(b[4], lon); b[5] = max(b[5], lat); b[6] = max(b[6], lon)
                # Polígonos só com coordenada de endereço/face (1–3); 4+ = centroide de setor/localidade
                if c[i_nv] in ("1", "2", "3"):
                    celula[(h3.latlng_to_cell(lat, lon, H3_RES), cep[:5])] += 1
                if c[i_loc]:
                    d = local[(m, norm(c[i_loc]))]
                    d[0] += 1; d[1] += lat; d[2] += lon

    print(f"fim: {lidas:,} linhas · {usadas:,} na região · {len(cep8):,} CEPs · {len(celula):,} células · {time.time() - t0:.0f}s")
    with open(saida, "wb") as f:
        pickle.dump(
            {"h3_res": H3_RES, "cep8": dict(cep8), "celula": dict(celula), "mun": dict(mun), "local": dict(local)},
            f,
            protocol=pickle.HIGHEST_PROTOCOL,
        )
    print("salvo em", saida)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("entradas", nargs="+", help=".zip, .csv ou .csv.gz do CNEFE")
    ap.add_argument("--regiao", choices=list(REGIOES), default="rmsp")
    ap.add_argument("--saida", help="padrão: .dados/cnefe-<regiao>.pkl")
    a = ap.parse_args()
    main(a.regiao, a.entradas, a.saida or f".dados/cnefe-{a.regiao}.pkl")
