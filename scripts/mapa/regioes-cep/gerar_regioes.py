"""
Etapa 2 — gera as regiões de CEP-5 da RMSP e a cobertura de entrega na VTEX.

Uso (a partir da raiz do repo, depois de extrair_cnefe.py e tabelas_frete.py):
    python3 scripts/mapa/regioes-cep/gerar_regioes.py [.dados/cnefe-rmsp.pkl]

Como funciona:
  * Cada célula H3 (res. 10) recebe o CEP-5 com mais endereços dentro dela;
    buracos pequenos (ruas, praças) são preenchidos pela maioria dos vizinhos.
  * As células de cada CEP-5 são dissolvidas num (multi)polígono e simplificadas.
  * Cobertura VTEX de cada CEP-5 = fatia dos endereços (CNEFE) cujo CEP-8 está em
    alguma faixa das tabelas de frete (faixas-cep-vtex.csv; vale a união).

Saídas:
  * public/mapas/cep5-rmsp.geojson (estático, lido pelo mapa) — CEP-5 com município,
    nº de endereços, cobertura e tabelas que cobrem;
  * src/lib/mapa/dados/rmsp-meta.json (lido no servidor) — municípios (centro, limites),
    localidades (bairros) e o resumo da cobertura;
  * src/lib/mapa/dados/ceps-rmsp.json (servidor) — por CEP-5: limites e ponto médio de cada CEP-8
    (busca por CEP e ruas no mapa);
  * src/lib/mapa/dados/faixas-vtex.json (servidor) — faixas de cada tabela, já juntas.
Requer: pip install h3 shapely
"""
import csv
import json
import pickle
import sys
import unicodedata
from bisect import bisect_right
from collections import Counter, defaultdict
from pathlib import Path

import h3
from shapely.geometry import MultiPolygon, mapping, shape
from shapely.ops import unary_union

from rmsp import MUNICIPIOS

AQUI = Path(__file__).parent
RAIZ = AQUI.parents[2]
SAIDA = RAIZ / "public" / "mapas"
SAIDA_META = RAIZ / "src" / "lib" / "mapa" / "dados"

SIMPLIFICA = 0.00025  # graus (~25 m)
CASAS = 4  # ~10 m
MIN_LOCALIDADE = 300  # endereços para uma localidade (bairro) entrar no meta


def slug(txt: str) -> str:
    t = unicodedata.normalize("NFKD", txt.lower())
    t = "".join(c for c in t if not unicodedata.combining(c))
    return "-".join("".join(c if c.isalnum() else " " for c in t).split())


def arred(geom):
    def anel(coords):
        return [[round(x, CASAS), round(y, CASAS)] for x, y in coords]

    g = mapping(geom)
    if g["type"] == "Polygon":
        return {"type": "Polygon", "coordinates": [anel(r) for r in g["coordinates"]]}
    return {"type": "MultiPolygon", "coordinates": [[anel(r) for r in p] for p in g["coordinates"]]}


def juntar(faixas):
    """Ordena e junta faixas sobrepostas/contíguas → (inícios, fins) para busca binária."""
    juntas = []
    for a, b in sorted(faixas):
        if juntas and a <= juntas[-1][1] + 1:
            juntas[-1][1] = max(juntas[-1][1], b)
        else:
            juntas.append([a, b])
    return [a for a, _ in juntas], [b for _, b in juntas]


def carregar_faixas():
    por_tabela = defaultdict(list)
    with open(AQUI / "faixas-cep-vtex.csv", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            por_tabela[r["tabela"]].append((int(r["cep_inicio"]), int(r["cep_fim"])))
    return {t: juntar(fx) for t, fx in sorted(por_tabela.items())}


def cobre(idx, cep: int) -> bool:
    inis, fins = idx
    i = bisect_right(inis, cep) - 1
    return i >= 0 and cep <= fins[i]


def main(pkl: str) -> None:
    d = pickle.load(open(pkl, "rb"))
    tabelas = carregar_faixas()

    # --- CEP-8 → coberto? ; agregados por CEP-5 ------------------------------
    cep5_n = Counter()
    cep5_mun = defaultdict(Counter)
    cep5_coberto = Counter()
    cep5_tabelas = defaultdict(set)
    for cep8, (n, _lat, _lon, mun) in d["cep8"].items():
        c5 = cep8[:5]
        cep5_n[c5] += n
        cep5_mun[c5][mun] += n
        quem = [t for t, idx in tabelas.items() if cobre(idx, int(cep8))]
        if quem:
            cep5_coberto[c5] += n
            cep5_tabelas[c5].update(quem)

    # --- células H3 → CEP-5 majoritário --------------------------------------
    votos = defaultdict(Counter)
    for (cel, c5), n in d["celula"].items():
        votos[cel][c5] += n
    dono = {cel: v.most_common(1)[0][0] for cel, v in votos.items()}

    for _ in range(3):  # preenche buracos pequenos (ruas, praças, quadras sem endereço)
        novos = {}
        candidatas = {nb for cel in dono for nb in h3.grid_disk(cel, 1)} - dono.keys()
        for cel in candidatas:
            viz = [dono[nb] for nb in h3.grid_ring(cel, 1) if nb in dono]
            if len(viz) >= 3:
                novos[cel] = Counter(viz).most_common(1)[0][0]
        dono.update(novos)

    celulas = defaultdict(list)
    for cel, c5 in dono.items():
        celulas[c5].append(cel)

    # --- polígonos ------------------------------------------------------------
    area_celula = h3.average_hexagon_area(d["h3_res"], "km^2") / 12365  # em graus² (lat ~ -23,5)
    feats = []
    limites_cep5 = {}
    for c5 in sorted(celulas):
        forma = shape(h3.cells_to_h3shape(celulas[c5]).__geo_interface__)
        partes = list(forma.geoms) if isinstance(forma, MultiPolygon) else [forma]
        maior = max(p.area for p in partes)
        partes = [p for p in partes if p.area >= min(maior, 2.5 * area_celula)]  # sem ilhas de 1–2 células
        geom = unary_union(partes).simplify(SIMPLIFICA, preserve_topology=True)
        if geom.is_empty:
            continue
        n = cep5_n[c5] or 1
        mun = cep5_mun[c5].most_common(1)[0][0] if cep5_mun[c5] else None
        props = {
            "cep5": c5,
            "municipio": MUNICIPIOS.get(mun, ""),
            "n": cep5_n[c5],
            "cobertura": round(cep5_coberto[c5] / n, 3),
        }
        if cep5_tabelas[c5]:
            props["tabelas"] = ",".join(sorted(cep5_tabelas[c5]))
        feats.append({"type": "Feature", "id": int(c5), "properties": props, "geometry": arred(geom)})
        x0, y0, x1, y1 = geom.bounds
        limites_cep5[c5] = [round(x0, 4), round(y0, 4), round(x1, 4), round(y1, 4)]

    SAIDA.mkdir(parents=True, exist_ok=True)
    with open(SAIDA / "cep5-rmsp.geojson", "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": feats}, f, ensure_ascii=False, separators=(",", ":"))

    # --- meta -----------------------------------------------------------------
    municipios = {}
    for cod, (n, sla, slo, la0, lo0, la1, lo1) in d["mun"].items():
        nome = MUNICIPIOS[cod]
        municipios[slug(nome)] = {
            "ibge": cod,
            "nome": nome,
            "centro": [round(slo / n, 5), round(sla / n, 5)],
            "limites": [[round(lo0, 4), round(la0, 4)], [round(lo1, 4), round(la1, 4)]],
            "enderecos": n,
        }
    localidades = defaultdict(dict)
    for (cod, nome), (n, sla, slo) in d["local"].items():
        if n >= MIN_LOCALIDADE:
            localidades[slug(MUNICIPIOS[cod])][slug(nome)] = [round(slo / n, 5), round(sla / n, 5), n]

    total = sum(cep5_n.values())
    cobertos = sum(cep5_coberto.values())
    vtex = {
        "tabelas": list(tabelas),
        "enderecos": total,
        "cobertos": cobertos,
        "cep5Total": sum(1 for f in feats if f["properties"]["cobertura"] >= 0.995),
        "cep5Parcial": sum(1 for f in feats if 0 < f["properties"]["cobertura"] < 0.995),
    }
    SAIDA_META.mkdir(parents=True, exist_ok=True)
    with open(SAIDA_META / "rmsp-meta.json", "w", encoding="utf-8") as f:
        json.dump(
            {
                "fonte": "IBGE, CNEFE 2022 (endereços) · tabelas de frete da VTEX (CEPs de entrega)",
                "municipios": municipios,
                "localidades": localidades,
                "vtex": vtex,
            },
            f,
            ensure_ascii=False,
            separators=(",", ":"),
        )
    # --- CEP-8 (pontos) e faixas, para o servidor -------------------------------
    # p: ponto médio do CEP-8; x: CEP-8 existe mas o ponto médio cai fora da região do
    # CEP-5 (endereços com coordenada errada puxam a média) → sem ponto confiável.
    ceps = defaultdict(lambda: {"p": {}})
    for c5, lim in limites_cep5.items():
        ceps[c5]["b"] = lim
    folga = 0.003
    for cep8, (n, sla, slo, mun) in d["cep8"].items():
        c = ceps[cep8[:5]]
        x, y = round(slo / n, 5), round(sla / n, 5)
        b = c.get("b")
        if b and not (b[0] - folga <= x <= b[2] + folga and b[1] - folga <= y <= b[3] + folga):
            c.setdefault("x", []).append(cep8[5:])
        else:
            c["p"][cep8[5:]] = [x, y]
        c["m"] = MUNICIPIOS.get(mun, "")
    with open(SAIDA_META / "ceps-rmsp.json", "w", encoding="utf-8") as f:
        json.dump(ceps, f, ensure_ascii=False, separators=(",", ":"))
    with open(SAIDA_META / "faixas-vtex.json", "w", encoding="utf-8") as f:
        json.dump({t: [[a, b] for a, b in zip(*idx)] for t, idx in tabelas.items()}, f, separators=(",", ":"))

    print(f"{len(feats)} CEP-5 · {total:,} endereços · com entrega VTEX {cobertos / total:.1%}")
    print(f"  CEP-5 com entrega total: {vtex['cep5Total']} · parcial: {vtex['cep5Parcial']}")
    for p in (SAIDA / "cep5-rmsp.geojson", SAIDA_META / "rmsp-meta.json", SAIDA_META / "ceps-rmsp.json", SAIDA_META / "faixas-vtex.json"):
        print(p.name, f"{p.stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else str(RAIZ / ".dados" / "cnefe-rmsp.pkl"))
