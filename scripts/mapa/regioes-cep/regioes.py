"""Regiões do mapa do Território: municípios (código IBGE → nome), UF das tabelas de frete e nomes dos arquivos."""
from dataclasses import dataclass

from rmsp import MUNICIPIOS as RMSP

GRANDE_RIO: dict[int, str] = {
    3303302: "Niterói",
    3304557: "Rio de Janeiro",
    3304904: "São Gonçalo",
}


@dataclass(frozen=True)
class Regiao:
    nome: str
    #: só as tabelas de frete desta UF contam na cobertura (há um CEP do Rio na tabela de sexta de SP)
    uf: str
    municipios: dict[int, str]
    #: endereços para uma localidade (bairro) ter posição no mapa
    min_localidade: int = 300
    #: pedaços menores que esta fatia do maior não contam nos limites do CEP-5 (enquadramento da
    #: busca): endereços com CEP trocado no CNEFE criam manchas do outro lado da cidade
    fatia_min_limites: float = 0.0


#: a chave é o sufixo dos arquivos gerados (cep5-<chave>.geojson, <chave>-meta.json, ceps-<chave>.json)
REGIOES: dict[str, Regiao] = {
    "rmsp": Regiao("Grande São Paulo", "SP", RMSP),
    "rj": Regiao("Rio, Niterói e São Gonçalo", "RJ", GRANDE_RIO, min_localidade=1, fatia_min_limites=0.1),
}
