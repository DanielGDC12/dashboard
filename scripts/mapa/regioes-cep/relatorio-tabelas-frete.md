# Relatório de qualidade · tabelas de frete da VTEX

Gerado por `scripts/mapa/regioes-cep/tabelas_frete.py`; não editar à mão.
Nada disto é corrigido na VTEX (decisão de 18/12/2026): o importador só deduplica e junta faixas do lado do painel.

## Por planilha

| Planilha | Política | UF | Dia | Linhas | Duplicadas | Contidas | Sobrepostas | Invertidas | Faixas (juntas) | CEPs-8 | Valor | Prazo | Peso (g) |
|---|---|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|---|
| Segunda-Feira - RJ.xls | `1acc65` Segunda RJ | RJ | Segunda | 2226 | 1123 | 554 | 56 | 0 | 397 | 65.072 | R$ 6,50 | 2 d | 1.800–99.999 |
| Terça-Feira - RJ.xls | `158ee7` Terça RJ | RJ | Terça | 217 | 0 | 0 | 0 | 0 | 205 | 236.267 | R$ 6,50 | 2 d | 1.800–1.000.000 |
| Quarta-Feira - RJ.xls | `11a93e` Quarta RJ | RJ | Quarta | 1220 | 0 | 3 | 0 | 0 | 1096 | 316.659 | R$ 6,50 | 2 d | 1.800–1.000.000 |
| Quinta-Feira - RJ.xls | `112184b` Quinta RJ | RJ | Quinta | 1574 | 1 | 0 | 1 | 0 | 1467 | 222.430 | R$ 6,50 | 2 d | 1.800–1.000.000 |
| Sexta-Feira - RJ.xls | `1c16cf8` Sexta RJ | RJ | Sexta | 493 | 0 | 1 | 0 | 0 | 396 | 65.071 | R$ 6,50 | 2 d | 1.800–1.000.000 |
| Sábado - RJ.xls | `1e539e6` Sábado RJ | RJ | Sábado | 672 | 0 | 1 | 0 | 0 | 629 | 341.716 | R$ 6,50 | 2 d | 1.800–1.000.000 |
| Segunda-Feira - SP.xls | `1acc656` Segunda-feira | SP | Segunda | 881 | 2 | 5 | 0 | 0 | 807 | 558.338 | R$ 7,90 | 2 d | 1.800–99.999 |
| Terça-Feira - SP.xls | `158ee71` Terça | SP | Terça | 858 | 3 | 1 | 0 | 0 | 821 | 448.512 | R$ 7,90 | 2 d | 1.800–1.000.000 |
| Quarta-Feira -SP.xls | `11a93e5` Quarta-feira | SP | Quarta | 520 | 0 | 1 | 0 | 0 | 489 | 214.495 | R$ 7,90 | 2 d | 1.800–1.000.000 |
| Quinta-Feira - SP.xls | `112184c` Quinta-feira | SP | Quinta | 203 | 1 | 1 | 0 | 0 | 190 | 203.639 | R$ 7,90 | 2 d | 1.800–1.000.000 |
| Sexta-Feira - SP.xls | `1343abb` Sexta | SP | Sexta | 1550 | 1 | 2 | 0 | 0 | 1490 | 507.034 | R$ 7,90 | 2 d | 1.800–1.000.000 |

## Avisos

- **Sexta-Feira - SP.xls**: CEP fora de SP: `22793081` (exceção conhecida: CEP do RJ na tabela SP Sexta; fica como está na VTEX.)
- Peso máximo diferente do padrão (1.000.000 g): RJ Segunda (99.999 g), SP Segunda (99.999 g). Regra de negócio do cliente; o painel não mexe.

## CEPs em mais de uma UF

- `22793081`: RJ Segunda, RJ Quarta, RJ Sexta, SP Sexta. No painel o CEP recebe só os dias da UF do seu município.

## Dias por CEP-8 (intervalo numérico de CEP, não endereços)

| UF | 1 dia | 2 dias | 3 dias | 4+ dias | União (CEPs-8) |
|---|--:|--:|--:|--:|--:|
| RJ | 47,5% | 44,1% | 8,4% | 0,0% | 775.356 |
| SP | 88,9% | 10,4% | 0,6% | 0,0% | 1.729.687 |
