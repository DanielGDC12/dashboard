# Regiões de CEP e CEPs de entrega da VTEX (mapa do Território)

Gera as regiões **CEP-5** de cada região do mapa (`regioes.py`: `rmsp` = Grande São Paulo;
`rj` = Rio, Niterói e São Gonçalo) e calcula, para cada uma, a **cobertura de entrega
na VTEX**: a fatia dos endereços cujo CEP está nas faixas das tabelas de frete exportadas da VTEX
(vale a união das tabelas da UF). Tudo estático, sem custo: o mapa lê `public/mapas/cep5-<regiao>.geojson`
e o servidor lê `src/lib/mapa/dados/<regiao>-meta.json`.

## Passo a passo (a partir da raiz do repo)
```bash
pip install h3 shapely xlrd

# 1. Tabelas de frete da VTEX (.xls com ZipCodeStart/ZipCodeEnd) em .dados/tabelas-frete/
python3 scripts/mapa/regioes-cep/tabelas_frete.py
#    → faixas-cep-vtex.csv (versionado) e supabase/seeds/tabelas_frete_vtex.sql

# 2a. SP: CNEFE 2022 do estado (IBGE, ~1 GB):
#    https://ftp.ibge.gov.br/Cadastro_Nacional_de_Enderecos_para_Fins_Estatisticos/Censo_Demografico_2022/Arquivos_CNEFE/CSV/UF/35_SP.zip
python3 scripts/mapa/regioes-cep/extrair_cnefe.py <caminho>/35_SP.zip                 # ~1,5 min
# 2b. RJ: os três municípios (IBGE, .../CSV/Municipio/33_RJ/, .csv, .csv.gz ou .zip)
python3 scripts/mapa/regioes-cep/extrair_cnefe.py --regiao rj <3304557> <3303302> <3304904>   # ~20 s

# 3. Polígonos + cobertura
python3 scripts/mapa/regioes-cep/gerar_regioes.py               # SP, ~15 s
python3 scripts/mapa/regioes-cep/gerar_regioes.py --regiao rj   # RJ, ~2 s
```
Quando só as tabelas da VTEX mudarem: passos 1 e 3 nas duas regiões (os pickles do passo 2, em `.dados/`, continuam valendo).

## Como as regiões são feitas
- Cada célula H3 (res. 10, ~66 m de aresta) recebe o CEP-5 com mais endereços do CNEFE dentro dela
  (só coordenadas de endereço/face, `NV_GEO_COORD` 1–3); buracos pequenos são preenchidos pelos vizinhos.
- As células de cada CEP-5 são dissolvidas e simplificadas (~25 m). Limites são **aproximados**.
- Por CEP-5: `cobertura` (fatia dos endereços com entrega na VTEX) e `tabelas` (códigos das tabelas que cobrem).
- `rmsp.py`: os 39 municípios da RMSP (código IBGE conferido com os centroides do CNEFE).
