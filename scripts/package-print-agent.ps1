param([string]$Output = (Join-Path (Get-Location) 'ComandaPrintAgent.zip'))
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$stage = Join-Path $env:TEMP ('ComandaPrintAgent-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path (Join-Path $stage 'scripts') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $stage 'backend\infrastructure') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $stage 'docs') -Force | Out-Null
foreach ($file in @('scripts\print-agent.mjs','scripts\run-print-agent.ps1',
  'scripts\print-thermal.ps1','scripts\test-print-agent.ps1',
  'scripts\install-print-agent.ps1',
  'backend\infrastructure\windows-printing.mjs')) {
  Copy-Item -LiteralPath (Join-Path $root $file) -Destination (Join-Path $stage $file)
}
Copy-Item -LiteralPath (Join-Path $root 'docs\PRINT-AGENT.md') -Destination (Join-Path $stage 'docs\PRINT-AGENT.md')
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $Output -Force
Write-Output $Output
