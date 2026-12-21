$ErrorActionPreference = 'Stop'
$base = Join-Path $env:ProgramData 'ComandaLoja'
$status = [ordered]@{ checkedAt = (Get-Date).ToString('o'); ok = $false; app = ''; tunnel = ''; bind = @(); publicHttp = 0; setup = $null; error = '' }
for ($attempt = 1; $attempt -le 18; $attempt++) {
  try {
    $status.error = ''
    $status.app = (Get-ScheduledTask -TaskName 'ComandaLoja').State.ToString()
    $status.tunnel = (Get-Service -Name 'cloudflared').Status.ToString()
    $status.bind = @(Get-NetTCPConnection -State Listen | Where-Object LocalPort -eq 3180 | ForEach-Object LocalAddress)
    $response = Invoke-WebRequest -Uri 'https://pedidos.macburguerdojoaquim.com.br/api/session' -UseBasicParsing -TimeoutSec 10
    $status.publicHttp = $response.StatusCode
    $status.setup = ($response.Content | ConvertFrom-Json).setup
    $status.ok = $status.app -eq 'Running' -and $status.tunnel -eq 'Running' -and
      $status.bind.Count -eq 1 -and $status.bind[0] -eq '127.0.0.1' -and
      $status.publicHttp -eq 200 -and $status.setup -eq $false
  } catch { $status.error = $_.Exception.Message }
  $status.checkedAt = (Get-Date).ToString('o')
  $status | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $base 'postboot.json') -Encoding utf8
  if ($status.ok) { exit 0 }
  Start-Sleep -Seconds 10
}
exit 1
