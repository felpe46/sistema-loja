$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$config = Join-Path $root 'agent.env'
if (!(Test-Path -LiteralPath $config)) { throw 'Agente ainda não instalado.' }
$values = @{}
Get-Content -LiteralPath $config | ForEach-Object {
  if ($_ -match '^([A-Z_]+)=(.*)$') { $values[$matches[1]] = $matches[2].Trim('"') }
}
$payload = @{
  queue = $values.COMANDA_THERMAL_PRINTER
  width = [int]$values.COMANDA_THERMAL_WIDTH_MM
  document = 'Teste Comanda Loja'
  rows = @('TESTE DE IMPRESSAO', 'Sem pedido ou cobranca', ('Fila: ' + $values.COMANDA_THERMAL_PRINTER))
} | ConvertTo-Json -Compress -Depth 3
$payload | & powershell.exe -NoProfile -NonInteractive -File (Join-Path $PSScriptRoot 'print-thermal.ps1')
if ($LASTEXITCODE -ne 0) { throw "Falha na impressao local. Codigo: $LASTEXITCODE" }
Write-Output 'Trabalho de teste enviado ao Windows. Confira a saida fisica da termica.'
