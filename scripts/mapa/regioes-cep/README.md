# Regiões de CEP e CEPs de entrega da VTEX (mapa do Território)

Gera as regiões **CEP-5** da Grande São Paulo e calcula, para cada uma, a **cobertura de entrega
na VTEX**: a fatia dos endereços cujo CEP está nas faixas das tabelas de frete exportadas da VTEX
(vale a união das tabelas). Tudo estático, sem custo: o mapa lê `public/mapas/cep5-rmsp.geojson`
e o servidor lê `src/lib/mapa/dados/rmsp-meta.json`.

## Passo a passo (a partir da raiz do repo)
```bash
pip install h3 shapely xlrd

# 1. Tabelas de frete da VTEX (.xls com ZipCodeStart/ZipCodeEnd) em .dados/tabelas-frete/
python3 scripts/mapa/regioes-cep/tabelas_frete.py
#    → faixas-cep-vtex.csv (versionado) e supabase/seeds/tabelas_frete_vtex.sql

# 2. CNEFE 2022 de SP (IBGE, ~1 GB):
#    https://ftp.ibge.gov.br/Cadastro_Nacional_de_Enderecos_para_Fins_Estatisticos/Censo_Demografico_2022/Arquivos_CNEFE/CSV/UF/35_SP.zip
python3 scripts/mapa/regioes-cep/extrair_cnefe.py <caminho>/35_SP.zip .dados/cnefe-rmsp.pkl   # ~1,5 min

# 3. Polígonos + cobertura
python3 scripts/mapa/regioes-cep/gerar_regioes.py .dados/cnefe-rmsp.pkl                        # ~15 s
```
Quando só as tabelas da VTEX mudarem: passos 1 e 3 (o pickle do passo 2 continua valendo).

## Como as regiões são feitas
- Cada célula H3 (res. 10, ~66 m de aresta) recebe o CEP-5 com mais endereços do CNEFE dentro dela
  (só coordenadas de endereço/face, `NV_GEO_COORD` 1–3); buracos pequenos são preenchidos pelos vizinhos.
- As células de cada CEP-5 são dissolvidas e simplificadas (~25 m). Limites são **aproximados**.
- Por CEP-5: `cobertura` (fatia dos endereços com entrega na VTEX) e `tabelas` (códigos das tabelas que cobrem).
- `rmsp.py`: os 39 municípios da RMSP (código IBGE conferido com os centroides do CNEFE).
