<#
  Gera o mapa base do Painel de Entregas em PMTiles, recortando o build
  diário da Protomaps (dados OpenStreetMap).

  Regiões (arquivos scripts\mapa\regiao-<nome>.geojson):
    grande-sp  Região Metropolitana de SP (padrão; z14 ~ 50 MB) -> mantiqueira.pmtiles
    rj         Rio, Niterói e São Gonçalo (z14) -> mantiqueira-rj.pmtiles
    sp-rj      Grande SP + Campinas/Jundiaí + Grande Rio/Niterói (z15 ~ 206 MB)

  Uso (PowerShell, na raiz do repo):
    powershell -ExecutionPolicy Bypass -File scripts\mapa\gerar-pmtiles.ps1
    powershell -ExecutionPolicy Bypass -File scripts\mapa\gerar-pmtiles.ps1 -Regiao rj
    powershell -ExecutionPolicy Bypass -File scripts\mapa\gerar-pmtiles.ps1 -Data 20261126

  Saída: .mapas\<arquivo>.pmtiles (fora do public/ e fora do git). Subir os dois
  arquivos na raiz do bucket "Mantiqueira Mapas" (src/lib/mapa/config.ts).
  Rodar de novo periodicamente (ex.: 1x por mês) para atualizar a base.
#>
param(
  # Data do build (AAAAMMDD). Padrão: ontem. Builds antigos são apagados após alguns dias.
  [string]$Data = (Get-Date).AddDays(-1).ToString("yyyyMMdd"),
  # Região: nome do arquivo scripts\mapa\regiao-<nome>.geojson
  [string]$Regiao = "grande-sp",
  # Zoom máximo. 14 já mostra as ruas; acima disso o MapLibre amplia o último zoom.
  [int]$MaxZoom = 14
)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$raiz   = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$bin    = Join-Path $PSScriptRoot ".bin"
$exe    = Join-Path $bin "pmtiles.exe"
$saida  = Join-Path $raiz ".mapas"
$arqRegiao = Join-Path $PSScriptRoot "regiao-$Regiao.geojson"
if (-not (Test-Path $arqRegiao)) { throw "Região não encontrada: $arqRegiao" }
New-Item -ItemType Directory -Force $bin, $saida | Out-Null

# 1. CLI pmtiles (go-pmtiles), baixada uma vez da release oficial no GitHub
if (-not (Test-Path $exe)) {
  Write-Host "Baixando a CLI pmtiles..."
  $rel   = Invoke-RestMethod "https://api.github.com/repos/protomaps/go-pmtiles/releases/latest"
  $asset = $rel.assets | Where-Object { $_.name -like "*Windows_x86_64.zip" } | Select-Object -First 1
  if (-not $asset) { throw "Não achei o binário Windows na release $($rel.tag_name)." }
  $zip = Join-Path $bin $asset.name
  Invoke-WebRequest $asset.browser_download_url -OutFile $zip
  Expand-Archive $zip -DestinationPath $bin -Force
  Remove-Item $zip
  Write-Host "pmtiles $($rel.tag_name) instalado em $bin"
}

# 2. Recorte (baixa só os tiles da região, não o planeta)
$origem  = "https://build.protomaps.com/$Data.pmtiles"
$nome    = if ($Regiao -eq "rj") { "mantiqueira-rj.pmtiles" } else { "mantiqueira.pmtiles" }
$arquivo = Join-Path $saida $nome
Write-Host "Recortando $origem (região $Regiao, maxzoom $MaxZoom)..."
& $exe extract $origem $arquivo "--region=$arqRegiao" "--maxzoom=$MaxZoom"
if ($LASTEXITCODE -ne 0) { throw "Falhou o extract. Se o build $Data não existir mais, rode com -Data <outra data>." }

# 3. Resumo
$mb = [math]::Round((Get-Item $arquivo).Length / 1MB, 1)
Write-Host ""
Write-Host "OK: $arquivo ($mb MB)"
if ($mb -gt 50) {
  Write-Host "Atenção: acima de 50 MB, que é o limite de upload do plano Free do Supabase." -ForegroundColor Yellow
  Write-Host "Opções: rodar com -MaxZoom menor, usar plano Pro, ou hospedar no Cloudflare R2." -ForegroundColor Yellow
}
& $exe show $arquivo | Select-Object -First 12
