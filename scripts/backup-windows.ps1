param([string]$Root = (Split-Path $PSScriptRoot -Parent))
$ErrorActionPreference = 'Stop'
$base = Join-Path $env:ProgramData 'ComandaLoja'
$env:COMANDA_CONFIG_FILE = Join-Path $base 'comanda-loja.env'
$node = (Get-Command node.exe -ErrorAction Stop).Source
Set-Location -LiteralPath $Root
& $node (Join-Path $Root 'scripts/backup-persistent.mjs') *>> (Join-Path $base 'backup.log')
exit $LASTEXITCODE
