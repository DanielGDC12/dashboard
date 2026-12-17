"""
Etapa 1 — lê o CNEFE 2022 de SP (zip do IBGE, em streaming, sem descompactar)
e agrega os endereços da Região Metropolitana de São Paulo.

Uso (a partir da raiz do repo):
    python3 scripts/mapa/regioes-cep/extrair_cnefe.py <caminho/35_SP.zip> [.dados/cnefe-rmsp.pkl]

Saída (pickle, poucos MB): agregados por CEP-8, por célula H3 × CEP-5,
por município e por localidade (bairro). Leva alguns minutos (~25 mi linhas).
Requer: pip install h3
"""
import io
import pickle
import sys
import time
import unicodedata
import zipfile
from collections import defaultdict

import h3

from rmsp import MUNICIPIOS

H3_RES = 10  # ~0,015 km² por célula (aresta ~66 m)


def norm(txt: str) -> str:
    t = unicodedata.normalize("NFKD", txt.strip().upper())
    return "".join(c for c in t if not unicodedata.combining(c))


def main(zip_path: str, saida: str) -> None:
    rmsp = set(MUNICIPIOS)
    cep8 = defaultdict(lambda: [0, 0.0, 0.0, 0])  # n, soma_lat, soma_lon, mun
    celula = defaultdict(int)  # (h3, cep5) -> n
    mun = defaultdict(lambda: [0, 0.0, 0.0, 90.0, 180.0, -90.0, -180.0])
    local = defaultdict(lambda: [0, 0.0, 0.0])  # (mun, localidade) -> n, lat, lon

    z = zipfile.ZipFile(zip_path)
    nome = z.namelist()[0]
    t0 = time.time()
    lidas = usadas = 0
    with z.open(nome) as f:
        texto = io.TextIOWrapper(f, encoding="latin-1", newline="")
        cab = texto.readline().rstrip("\r\n").split(";")
        i_mun, i_cep, i_loc = cab.index("COD_MUNICIPIO"), cab.index("CEP"), cab.index("DSC_LOCALIDADE")
        i_lat, i_lon, i_nv = cab.index("LATITUDE"), cab.index("LONGITUDE"), cab.index("NV_GEO_COORD")
        for linha in texto:
            lidas += 1
            if lidas % 2_000_000 == 0:
                print(f"{lidas:>12,} linhas · {usadas:,} na RMSP · {time.time() - t0:.0f}s", flush=True)
            c = linha.split(";", i_nv + 1)
            m = int(c[i_mun])
            if m not in rmsp:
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

    print(f"fim: {lidas:,} linhas · {usadas:,} na RMSP · {len(cep8):,} CEPs · {len(celula):,} células · {time.time() - t0:.0f}s")
    with open(saida, "wb") as f:
        pickle.dump(
            {"h3_res": H3_RES, "cep8": dict(cep8), "celula": dict(celula), "mun": dict(mun), "local": dict(local)},
            f,
            protocol=pickle.HIGHEST_PROTOCOL,
        )
    print("salvo em", saida)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else ".dados/cnefe-rmsp.pkl")
