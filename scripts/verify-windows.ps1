param([switch]$RunBackup)
$ErrorActionPreference = 'Stop'
$base = Join-Path $env:ProgramData 'ComandaLoja'
if ($RunBackup) { Start-ScheduledTask -TaskName 'ComandaLojaBackup' }
$app = Get-ScheduledTask -TaskName 'ComandaLoja'
$backup = Get-ScheduledTask -TaskName 'ComandaLojaBackup'
$postboot = Get-ScheduledTask -TaskName 'ComandaLojaPostBootCheck'
$service = Get-Service -Name 'cloudflared'
$port = Get-NetTCPConnection -State Listen | Where-Object LocalPort -eq 3180
$result = [pscustomobject]@{
  appTask = $app.State.ToString()
  appTrigger = ($app.Triggers | Select-Object -First 1).CimClass.CimClassName
  backupTask = $backup.State.ToString()
  postBootTask = $postboot.State.ToString()
  backupLastResult = (Get-ScheduledTaskInfo -TaskName 'ComandaLojaBackup').LastTaskResult
  cloudflared = $service.Status.ToString()
  cloudflaredStart = $service.StartType.ToString()
  bindAddresses = @($port | ForEach-Object LocalAddress)
  checkedAt = (Get-Date).ToString('o')
}
$result | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $base 'verify-windows.json') -Encoding utf8
$result | Format-List
