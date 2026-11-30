<#
  Gera o mapa base do Painel de Entregas (Grande SP + Grande Rio) em PMTiles,
  recortando o build diário da Protomaps (dados OpenStreetMap).

  Uso (PowerShell, na raiz do repo):
    powershell -ExecutionPolicy Bypass -File scripts\mapa\gerar-pmtiles.ps1
    powershell -ExecutionPolicy Bypass -File scripts\mapa\gerar-pmtiles.ps1 -MaxZoom 14
    powershell -ExecutionPolicy Bypass -File scripts\mapa\gerar-pmtiles.ps1 -Data 20261126

  Saída: .mapas\mantiqueira.pmtiles (fora do public/ e fora do git).
  Rodar de novo periodicamente (ex.: 1x por mês) para atualizar a base.
#>
param(
  # Data do build (AAAAMMDD). Padrão: ontem. Builds antigos são apagados após alguns dias.
  [string]$Data = (Get-Date).AddDays(-1).ToString("yyyyMMdd"),
  # Zoom máximo. 15 mostra ruas; acima disso o MapLibre amplia o próprio z15.
  [int]$MaxZoom = 15
)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$raiz   = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$bin    = Join-Path $PSScriptRoot ".bin"
$exe    = Join-Path $bin "pmtiles.exe"
$saida  = Join-Path $raiz ".mapas"
$regiao = Join-Path $PSScriptRoot "regiao.geojson"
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
$arquivo = Join-Path $saida "mantiqueira.pmtiles"
Write-Host "Recortando $origem (maxzoom $MaxZoom)..."
& $exe extract $origem $arquivo "--region=$regiao" "--maxzoom=$MaxZoom"
if ($LASTEXITCODE -ne 0) { throw "Falhou o extract. Se o build $Data não existir mais, rode com -Data <outra data>." }

# 3. Resumo
$mb = [math]::Round((Get-Item $arquivo).Length / 1MB, 1)
Write-Host ""
Write-Host "OK: $arquivo ($mb MB)"
if ($mb -gt 50) {
  Write-Host "Atenção: acima de 50 MB, que é o limite de upload do plano Free do Supabase." -ForegroundColor Yellow
  Write-Host "Opções: rodar com -MaxZoom 14, usar plano Pro, ou hospedar no Cloudflare R2." -ForegroundColor Yellow
}
& $exe show $arquivo | Select-Object -First 12
