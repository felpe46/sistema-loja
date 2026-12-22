param(
  [Parameter(Mandatory)][string]$PrinterName,
  [ValidateSet(58,80)][int]$WidthMm = 80,
  [string]$RunAsUser = [Security.Principal.WindowsIdentity]::GetCurrent().Name,
  [string]$ServerUrl = 'https://pedidos.macburguerdojoaquim.com.br'
)
$ErrorActionPreference = 'Stop'
if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw 'Execute em PowerShell como administrador.'
}
$origin = [Uri]$ServerUrl
if ($origin.Scheme -ne 'https' -or $origin.AbsolutePath -ne '/' -or
  $origin.Query -or $origin.Fragment -or $origin.UserInfo) {
  throw 'Informe somente a origem HTTPS do sistema.'
}
$printer = Get-Printer -Name $PrinterName -ErrorAction Stop
if ($printer.DriverName -match 'PDF|XPS|OneNote|Fax|L1250' -or
    $printer.PortName -match '^(FILE:|PORTPROMPT:|NUL:)$') {
  throw 'A fila selecionada não parece ser uma impressora térmica.'
}
if ($PrinterName -match '["\r\n]' -or $PrinterName.Length -gt 100) {
  throw 'O nome da fila contém caracteres incompatíveis com a configuração.'
}
$node = Join-Path $env:ProgramFiles 'nodejs\node.exe'
if (!(Test-Path -LiteralPath $node)) { throw 'Instale Node.js 24 ou superior para todos os usuários do Windows.' }
$major = [int]((& $node -p 'process.versions.node').Split('.')[0])
if ($major -lt 24) { throw 'Instale Node.js 24 ou superior neste computador.' }
$response = Invoke-WebRequest -Uri ($origin.AbsoluteUri.TrimEnd('/') + '/api/session') -UseBasicParsing -TimeoutSec 15
if ($response.StatusCode -ne 200) { throw 'O site não está acessível por HTTPS.' }
$secure = Read-Host 'Cole o token de impressão do servidor' -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try { $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
if ($token -notmatch '^[a-fA-F0-9]{64}$') { throw 'Token de impressão inválido.' }
$source = Split-Path $PSScriptRoot -Parent
$target = Join-Path $env:ProgramData 'ComandaPrintAgent'
$existingTask = Get-ScheduledTask -TaskName 'ComandaPrintAgent' -ErrorAction SilentlyContinue
if ($existingTask -and $existingTask.State -eq 'Running') {
  Stop-ScheduledTask -TaskName 'ComandaPrintAgent'
}
$sid = (New-Object -TypeName System.Security.Principal.NTAccount -ArgumentList $RunAsUser).Translate(
  [Security.Principal.SecurityIdentifier]).Value
New-Item -ItemType Directory -Path (Join-Path $target 'scripts') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $target 'backend\infrastructure') -Force | Out-Null
& icacls.exe $target /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' "*${sid}:(OI)(CI)M" | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Falha ao proteger a configuração do agente.' }
foreach ($file in @('scripts\print-agent.mjs','scripts\run-print-agent.ps1',
  'scripts\print-thermal.ps1','scripts\test-print-agent.ps1',
  'backend\infrastructure\windows-printing.mjs')) {
  Copy-Item -LiteralPath (Join-Path $source $file) -Destination (Join-Path $target $file) -Force
}
$encoding = New-Object System.Text.UTF8Encoding($false)
[IO.File]::WriteAllText((Join-Path $target 'agent.env'),
  "COMANDA_PRINT_SERVER_URL=$($origin.AbsoluteUri.TrimEnd('/'))`r`n" +
  "COMANDA_PRINT_AGENT_TOKEN=$token`r`n" +
  "COMANDA_THERMAL_PRINTER=`"$PrinterName`"`r`n" +
  "COMANDA_THERMAL_WIDTH_MM=$WidthMm`r`n", $encoding)
[IO.File]::WriteAllText((Join-Path $target 'node-path.txt'), $node, $encoding)
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument (
  '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' +
  (Join-Path $target 'scripts\run-print-agent.ps1') + '"') -WorkingDirectory $target
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $RunAsUser
$principal = New-ScheduledTaskPrincipal -UserId $RunAsUser -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -RestartCount 100 -RestartInterval (New-TimeSpan -Minutes 1) `
  -ExecutionTimeLimit (New-TimeSpan -Seconds 0) -MultipleInstances IgnoreNew -StartWhenAvailable
Register-ScheduledTask -TaskName 'ComandaPrintAgent' -Action $action -Trigger $trigger `
  -Principal $principal -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName 'ComandaPrintAgent'
Write-Output "Agente instalado para $RunAsUser. Fila: $PrinterName ($WidthMm mm)."
Write-Output "Acompanhe C:\ProgramData\ComandaPrintAgent\agent.log e a fila do Windows."
