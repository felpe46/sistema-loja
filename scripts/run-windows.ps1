param([string]$Root = (Split-Path $PSScriptRoot -Parent))
$ErrorActionPreference = 'Stop'
$base = Join-Path $env:ProgramData 'ComandaLoja'
$env:COMANDA_CONFIG_FILE = Join-Path $base 'comanda-loja.env'
$node = (Get-Command node.exe -ErrorAction Stop).Source
$log = Join-Path $base 'server.log'
Set-Location -LiteralPath $Root
& $node (Join-Path $Root 'server.mjs') *>> $log
exit $LASTEXITCODE
