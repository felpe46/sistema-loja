# Execute em PowerShell elevado, depois de restaurar o banco e a chave em C:\ProgramData\ComandaLoja\dados.
param([switch]$Start)
$ErrorActionPreference = 'Stop'
if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw 'Execute em PowerShell como administrador.'
}
$root = Split-Path $PSScriptRoot -Parent
$base = Join-Path $env:ProgramData 'ComandaLoja'
$data = Join-Path $base 'dados'
$config = Join-Path $base 'comanda-loja.env'
$node = (Get-Command node.exe -ErrorAction Stop).Source
if (-not (Test-Path (Join-Path $root 'dist/index.html'))) { throw 'Execute npm run build antes de instalar.' }
if (-not (Test-Path (Join-Path $data 'comanda.sqlite'))) { throw 'Restaure o banco antes de instalar.' }
if (-not (Test-Path (Join-Path $data 'security.key'))) { throw 'Restaure security.key antes de instalar.' }
if (-not (Test-Path $config)) { throw 'Crie a configuração protegida antes de instalar.' }
$values = @{}
Get-Content -LiteralPath $config | ForEach-Object {
  if ($_ -match '^([A-Z_]+)=(.*)$') { $values[$matches[1]] = $matches[2].Trim('"') }
}
if ($values.COMANDA_HOST -ne '127.0.0.1' -or $values.COMANDA_TUNNEL_HOST -ne 'pedidos.macburguerdojoaquim.com.br' -or
    [IO.Path]::GetFullPath($values.COMANDA_DATA) -ne [IO.Path]::GetFullPath($data)) {
  throw 'Configuração do Tunnel, host ou dados inconsistente.'
}
if ($values.COMANDA_TLS_KEY -or $values.COMANDA_TLS_CERT -or $values.COMANDA_PUBLIC_HOST) { throw 'Remova TLS direto e acesso público direto.' }
if ((Get-Item (Join-Path $data 'security.key')).Length -ne 32) { throw 'security.key inválida.' }
$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls.exe $base /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' "*${sid}:(OI)(CI)F" | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Falha ao restringir permissões.' }
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $PSScriptRoot 'run-windows.ps1') + '" -Root "' + $root + '"') -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -RestartCount 100 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit (New-TimeSpan -Seconds 0) -MultipleInstances IgnoreNew -StartWhenAvailable
Register-ScheduledTask -TaskName 'ComandaLoja' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
$backupAction = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $PSScriptRoot 'backup-windows.ps1') + '" -Root "' + $root + '"') -WorkingDirectory $root
$backupTrigger = New-ScheduledTaskTrigger -Daily -At '03:30'
Register-ScheduledTask -TaskName 'ComandaLojaBackup' -Action $backupAction -Trigger $backupTrigger -Principal $principal -Settings $settings -Force | Out-Null
$checkAction = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $PSScriptRoot 'postboot-verify.ps1') + '"') -WorkingDirectory $root
Register-ScheduledTask -TaskName 'ComandaLojaPostBootCheck' -Action $checkAction -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
if (-not (Get-Service -Name 'cloudflared' -ErrorAction SilentlyContinue)) {
  $binary = Join-Path $base 'cloudflared/cloudflared.exe'
  if (-not (Test-Path $binary)) { throw 'Instale o cloudflared verificado antes de registrar o serviço.' }
  & $binary service install | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Falha ao instalar o serviço cloudflared.' }
}
$binary = Join-Path $base 'cloudflared/cloudflared.exe'
$cloudflaredConfig = Join-Path $base 'cloudflared/config.yml'
Set-ItemProperty -Path 'HKLM:\SYSTEM\CurrentControlSet\Services\Cloudflared' -Name ImagePath -Value ('"' + $binary + '" --config="' + $cloudflaredConfig + '" tunnel run')
Set-Service -Name 'cloudflared' -StartupType Automatic
& sc.exe failure cloudflared reset= 86400 actions= restart/60000/restart/60000/restart/60000 | Out-Null
if ($Start) { Start-ScheduledTask -TaskName 'ComandaLoja' }
if ($Start) { Restart-Service -Name 'cloudflared' -Force }
Write-Output "Tarefa ComandaLoja instalada. Node: $node"
