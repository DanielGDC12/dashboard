#!/usr/bin/env python3
"""Gera supabase/seeds/der_ficticio.sql — território e regras de TESTE do Painel de Entregas.

Sem assinaturas (08/12/2026): elas vêm só da VTEX, pela sincronização.

Sem histórico de publicações: o território entra como cadastro inicial (regras sem publicacao_id),
sem versões, envios, rascunhos, análises de impacto nem sincronizações. A primeira publicação feita
no painel vira a v1.

Determinístico (random.seed fixo). Data de referência: 27/11/2026.
dia_semana ISO: 1=seg … 7=dom.
"""
import json
import random
import unicodedata
from pathlib import Path
from datetime import date, datetime, timedelta, timezone

random.seed(20261127)
HOJE = date(2026, 11, 27)
BRT = timezone(timedelta(hours=-3))
OUT = "supabase/seeds/der_ficticio.sql"

lines = []


def q(v):
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return str(v)
    if isinstance(v, (dict, list)):
        return "'" + json.dumps(v, ensure_ascii=False).replace("'", "''") + "'::jsonb"
    if isinstance(v, datetime):
        return "'" + v.isoformat() + "'"
    if isinstance(v, date):
        return "'" + v.isoformat() + "'"
    return "'" + str(v).replace("'", "''") + "'"


def insert(table, cols, rows):
    if not rows:
        return
    lines.append(f"\n-- {table} ({len(rows)})")
    for i in range(0, len(rows), 200):
        chunk = rows[i:i + 200]
        vals = ",\n  ".join("(" + ", ".join(q(r[c]) for c in cols) + ")" for r in chunk)
        lines.append(f"insert into public.{table} ({', '.join(cols)}) values\n  {vals};")


def ts(d, h=0, m=0):
    return datetime(d.year, d.month, d.day, h, m, tzinfo=BRT)


def slug(s):
    import unicodedata
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return "-".join("".join(c if c.isalnum() else " " for c in s).split())


# Usuários fictícios que seeds antigos criavam em allowed_users (autores das versões v39–v44).
# O seed agora os apaga.
USUARIOS_ANTIGOS = ["ana.ribeiro@example.com", "carlos.menezes@example.com", "juliana.prado@example.com"]

# ---------------------------------------------------------------------------
# Geografia
# ---------------------------------------------------------------------------
estados = [
    dict(id=1, nome="São Paulo", sigla="SP", status="ATIVO", atualizado_em=ts(date(2026, 10, 30), 16, 5)),
    dict(id=2, nome="Rio de Janeiro", sigla="RJ", status="ATIVO", atualizado_em=ts(date(2026, 10, 30), 16, 5)),
    dict(id=3, nome="Minas Gerais", sigla="MG", status="INATIVO", atualizado_em=ts(date(2026, 10, 28), 9, 0)),
]
cidades = [
    dict(id=1, estado_id=1, nome="São Paulo", codigo_ibge="3550308", status="ATIVO", vtex_ref="area-sp-sao-paulo"),
    dict(id=2, estado_id=2, nome="Niterói", codigo_ibge="3303302", status="ATIVO", vtex_ref="area-rj-niteroi"),
    dict(id=3, estado_id=1, nome="Guarulhos", codigo_ibge="3518800", status="INATIVO", vtex_ref="area-sp-guarulhos"),
]
zonas = [
    dict(id=1, cidade_id=1, nome="Zona Oeste"), dict(id=2, cidade_id=1, nome="Zona Sul"),
    dict(id=3, cidade_id=1, nome="Centro"), dict(id=4, cidade_id=1, nome="Zona Norte"),
    dict(id=5, cidade_id=1, nome="Zona Leste"),
    dict(id=6, cidade_id=2, nome="Região das Praias da Baía"), dict(id=7, cidade_id=2, nome="Região Oceânica"),
]
# (nome, cidade_id, zona_id, prefixo CEP, status, peso de assinantes)
BAIRROS = [
    ("Pinheiros", 1, 1, "05422", "ATIVO", 9), ("Vila Madalena", 1, 1, "05433", "ATIVO", 5),
    ("Perdizes", 1, 1, "05014", "ATIVO", 4), ("Butantã", 1, 1, "05503", "INATIVO", 2),
    ("Lapa", 1, 1, "05074", "ATIVO", 2), ("Alto de Pinheiros", 1, 1, "05447", "ATIVO", 3),
    ("Moema", 1, 2, "04077", "ATIVO", 6), ("Vila Mariana", 1, 2, "04117", "ATIVO", 4),
    ("Itaim Bibi", 1, 2, "04533", "ATIVO", 4), ("Brooklin", 1, 2, "04571", "ATIVO", 3),
    ("Campo Belo", 1, 2, "04617", "ATIVO", 2), ("Saúde", 1, 2, "04143", "ATIVO", 2),
    ("Bela Vista", 1, 3, "01310", "ATIVO", 2), ("Consolação", 1, 3, "01302", "ATIVO", 2),
    ("República", 1, 3, "01045", "INATIVO", 0), ("Liberdade", 1, 3, "01503", "ATIVO", 1),
    ("Santana", 1, 4, "02012", "ATIVO", 2), ("Tucuruvi", 1, 4, "02304", "INATIVO", 0),
    ("Tatuapé", 1, 5, "03306", "ATIVO", 2), ("Mooca", 1, 5, "03102", "ATIVO", 2),
    ("Vila Formosa", 1, 5, "03356", "INATIVO", 0),
    ("Icaraí", 2, 6, "24220", "ATIVO", 6), ("Santa Rosa", 2, 6, "24240", "ATIVO", 3),
    ("Ingá", 2, 6, "24210", "ATIVO", 2), ("São Francisco", 2, 6, "24360", "ATIVO", 2),
    ("Centro", 2, 6, "24020", "ATIVO", 1), ("Itaipu", 2, 7, "24340", "ATIVO", 1),
    ("Piratininga", 2, 7, "24350", "ATIVO", 1), ("Camboinhas", 2, 7, "24358", "INATIVO", 0),
    ("Centro", 3, None, "07010", "INATIVO", 0), ("Vila Galvão", 3, None, "07071", "INATIVO", 0),
]
cid_by_id = {c["id"]: c for c in cidades}
bairros, peso_bairro = [], {}
for i, (nome, cid, zid, pref, st, peso) in enumerate(BAIRROS, start=1):
    bairros.append(dict(id=i, cidade_id=cid, zona_id=zid, nome=nome, status=st,
                        vtex_ref=f"{cid_by_id[cid]['vtex_ref']}-{slug(nome)}", _pref=pref))
    peso_bairro[i] = peso
B = {(b["nome"], b["cidade_id"]): b["id"] for b in bairros}
PINHEIROS, VMADALENA, BUTANTA = B[("Pinheiros", 1)], B[("Vila Madalena", 1)], B[("Butantã", 1)]
MOEMA, ITAIM = B[("Moema", 1)], B[("Itaim Bibi", 1)]
ICARAI, STAROSA = B[("Icaraí", 2)], B[("Santa Rosa", 2)]

RUAS_PINHEIROS = ["Rua dos Pinheiros", "Rua Teodoro Sampaio", "Rua Cardeal Arcoverde", "Rua Fradique Coutinho",
                  "Rua Artur de Azevedo", "Rua Capote Valente", "Rua Mourato Coelho", "Rua Ferreira de Araújo",
                  "Rua Butantã", "Rua Cunha Gago", "Rua Paes Leme", "Rua Joaquim Antunes", "Rua Lisboa",
                  "Rua Arruda Alvim"]
POOL = ["Rua das Acácias", "Rua dos Ipês", "Rua Bahia", "Rua Pernambuco", "Rua Sergipe", "Rua Alagoas",
        "Rua Ceará", "Rua Paraíba", "Rua Maranhão", "Rua Goiás", "Rua Tocantins", "Rua das Palmeiras",
        "Rua dos Jacarandás", "Rua Tupi", "Rua Aimorés", "Rua Bororós", "Rua Monte Alegre", "Rua das Hortênsias",
        "Rua das Magnólias", "Rua dos Girassóis", "Rua Dom Pedro II", "Rua Barão de Itapetininga",
        "Rua Visconde de Ouro Preto", "Rua Marquês de Paraná", "Rua Coronel Moreira César", "Rua Doutor Arnaldo",
        "Rua Professor Lima", "Rua Santa Clara", "Rua São Benedito", "Rua Gonçalves Dias", "Rua Castro Alves",
        "Rua Machado de Assis", "Rua Cecília Meireles", "Rua Tiradentes", "Rua Quinze de Novembro",
        "Rua Sete de Setembro", "Avenida das Américas", "Travessa do Sol", "Alameda dos Anjos", "Rua do Ouvidor"]

# Ruas e CEPs reais (CNEFE 2022/IBGE) para os bairros de São Paulo e Guarulhos — gerados por
# extrair_ruas_reais.py. Niterói continua com nomes do POOL e CEPs inventados (sem CNEFE do RJ).
REAIS = json.loads((Path(__file__).parent / "ruas_reais.json").read_text(encoding="utf-8"))


def _norm(t):
    t = unicodedata.normalize("NFKD", t.upper())
    return " ".join("".join(c for c in t if not unicodedata.combining(c)).split())


def ruas_do_bairro(b):
    """[(logradouro, cep)] do bairro. Mantém as chamadas ao random iguais às da versão antiga."""
    if b["id"] == PINHEIROS:
        idx = REAIS["São Paulo|Pinheiros|indice"]
        return [(n, idx.get(_norm(n)) or f"{b['_pref']}{(j * 37 + 10) % 1000:03d}") for j, n in enumerate(RUAS_PINHEIROS)]
    amostra = random.sample(POOL, random.randint(8, 13))
    reais = REAIS.get(f"{cid_by_id[b['cidade_id']]['nome']}|{b['nome']}")
    if reais:
        return [(n, c) for n, c in reais[: len(amostra)]]
    return [(n, f"{b['_pref']}{(j * 37 + 10) % 1000:03d}") for j, n in enumerate(amostra)]


ruas = []
rid = 0
for b in bairros:
    for j, (nome, cep) in enumerate(ruas_do_bairro(b)):
        rid += 1
        st = "ATIVO" if b["status"] == "ATIVO" else "INATIVO"
        if b["status"] == "ATIVO" and b["id"] != PINHEIROS and random.random() < 0.07:
            st = "INATIVO"
        ruas.append(dict(id=rid, bairro_id=b["id"], logradouro=nome, cep=cep, status=st,
                         segue_regra_bairro=True, vtex_ref=f"{b['vtex_ref']}-{slug(nome)}"))
R = {(r["logradouro"], r["bairro_id"]): r["id"] for r in ruas}
rua_by_id = {r["id"]: r for r in ruas}
bairro_by_id = {b["id"]: b for b in bairros}
# Pinheiros "Parcial": 3 ruas inativas
PIN_INATIVAS = [R[(n, PINHEIROS)] for n in ("Rua Lisboa", "Rua Arruda Alvim", "Rua Joaquim Antunes")]
for x in PIN_INATIVAS:
    rua_by_id[x]["status"] = "INATIVO"
# Ruas com regra própria
OVR = {R[("Rua Teodoro Sampaio", PINHEIROS)]: [3, 5], R[("Rua Cardeal Arcoverde", PINHEIROS)]: [2, 4]}
rua_moema = next(r["id"] for r in ruas if r["bairro_id"] == MOEMA and r["status"] == "ATIVO")
OVR[rua_moema] = [1, 4]
for x in OVR:
    rua_by_id[x]["segue_regra_bairro"] = False
# ---------------------------------------------------------------------------
# Regras vigentes (cadastro inicial, sem publicação de origem)
# ---------------------------------------------------------------------------
regras, regra_dias = [], []
V0 = date(2026, 11, 2)  # início das semanas de pedidos


def regra(nivel, eid, dias, ini=V0, fim=None):
    r = dict(id=len(regras) + 1, nivel=nivel, cidade_id=eid if nivel == "CIDADE" else None,
             bairro_id=eid if nivel == "BAIRRO" else None, rua_id=eid if nivel == "RUA" else None,
             publicacao_id=None, vigencia_inicio=ini, vigencia_fim=fim, _dias=dias)
    regras.append(r)
    for d in dias:
        regra_dias.append(dict(id=len(regra_dias) + 1, regra_id=r["id"], dia_semana=d))
    return r


regra("CIDADE", 1, [2, 4, 6])           # São Paulo: ter/qui/sáb
regra("CIDADE", 2, [3, 6])              # Niterói: qua/sáb
regra("BAIRRO", ITAIM, [1, 3, 5])       # seg/qua/sex
regra("BAIRRO", PINHEIROS, [2, 3, 4, 6])
regra("BAIRRO", MOEMA, [2, 3, 5])
for x, dias in OVR.items():
    regra("RUA", x, dias)


# ---------------------------------------------------------------------------
# Regra efetiva por data (espelha vw_regra_efetiva_rua)
# ---------------------------------------------------------------------------
def regra_em(rua_id, dia):
    r = rua_by_id[rua_id]
    b = bairro_by_id[r["bairro_id"]]
    vig = [x for x in regras if x["vigencia_inicio"] <= dia and (x["vigencia_fim"] is None or x["vigencia_fim"] > dia)]
    if not r["segue_regra_bairro"]:
        for x in vig:
            if x["nivel"] == "RUA" and x["rua_id"] == rua_id:
                return x
    for x in vig:
        if x["nivel"] == "BAIRRO" and x["bairro_id"] == b["id"]:
            return x
    for x in vig:
        if x["nivel"] == "CIDADE" and x["cidade_id"] == b["cidade_id"]:
            return x
    return None


# ---------------------------------------------------------------------------
# SQL
# ---------------------------------------------------------------------------
lines.append("""-- =============================================================================
-- Seed FICTÍCIO — Painel de Entregas (DER Iota.Hub)
-- Gerado por gen_seed.py · data de referência 27/11/2026 · dia_semana ISO (1=seg … 7=dom)
-- Reexecutável: apaga e recria todos os dados das tabelas do DER.
-- Sem histórico: nenhuma publicação, envio, rascunho, análise de impacto ou sincronização.
-- Sem assinaturas: elas vêm só da VTEX (sincronização). Território e regras são de teste.
-- =============================================================================
begin;

truncate table
  public.impacto_assinatura, public.analise_impacto, public.assinatura,
  public.sincronizacao, public.publicacao_envio,
  public.publicacao_item, public.rascunho_alteracao, public.regra_entrega_dia, public.regra_entrega,
  public.publicacao, public.rua, public.bairro, public.zona, public.cidade, public.estado
restart identity cascade;
""")
lines.append("-- usuários fictícios criados por versões antigas deste seed\ndelete from public.allowed_users where email in ("
             + ", ".join(q(e) for e in USUARIOS_ANTIGOS) + ");")

clean = lambda rows: [{k: v for k, v in r.items() if not k.startswith("_")} for r in rows]
insert("estado", ["id", "nome", "sigla", "status", "atualizado_em"], estados)
insert("cidade", ["id", "estado_id", "nome", "codigo_ibge", "status", "vtex_ref"], cidades)
insert("zona", ["id", "cidade_id", "nome"], zonas)
insert("bairro", ["id", "cidade_id", "zona_id", "nome", "status", "vtex_ref"], bairros)
insert("rua", ["id", "bairro_id", "logradouro", "cep", "status", "segue_regra_bairro", "vtex_ref"], ruas)
insert("regra_entrega", ["id", "nivel", "cidade_id", "bairro_id", "rua_id", "publicacao_id", "vigencia_inicio",
                         "vigencia_fim"], regras)
insert("regra_entrega_dia", ["id", "regra_id", "dia_semana"], regra_dias)

lines.append("\n-- acerta as sequences das colunas identity")
for t in ["estado", "cidade", "zona", "bairro", "rua", "publicacao", "regra_entrega", "regra_entrega_dia",
          "rascunho_alteracao", "publicacao_item", "publicacao_envio", "sincronizacao",
          "assinatura", "analise_impacto", "impacto_assinatura"]:
    lines.append(f"select setval(pg_get_serial_sequence('public.{t}', 'id'), (select coalesce(max(id), 0) + 1 from public.{t}), false);")
lines.append("\ncommit;\n")

import os
os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, "w", encoding="utf-8") as f:
    f.write("\n".join(lines))

print({k: len(v) for k, v in dict(estado=estados, cidade=cidades, zona=zonas, bairro=bairros, rua=ruas,
                                   regra=regras, regra_dia=regra_dias).items()})
