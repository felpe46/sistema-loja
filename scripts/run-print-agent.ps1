$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$node = (Get-Content -LiteralPath (Join-Path $root 'node-path.txt') -Raw).Trim()
$env:COMANDA_PRINT_AGENT_CONFIG = Join-Path $root 'agent.env'
& $node (Join-Path $PSScriptRoot 'print-agent.mjs') *>> (Join-Path $root 'agent.log')
exit $LASTEXITCODE
