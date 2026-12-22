$ErrorActionPreference = 'Stop'
$base = Join-Path $env:ProgramData 'ComandaLoja'
$config = Join-Path $base 'comanda-loja.env'
$tokenFile = Join-Path $base 'print-agent.token'
if (!(Test-Path -LiteralPath $config)) { throw 'Configuração do servidor não encontrada.' }
if ((Get-Content -LiteralPath $config) | Where-Object { $_ -match '^\s*COMANDA_PRINT_AGENT_TOKEN\s*=' }) {
  throw 'O servidor já possui um token de agente. Use o token existente ou faça uma rotação planejada.'
}
$bytes = New-Object byte[] 32
$generator = [Security.Cryptography.RandomNumberGenerator]::Create()
try { $generator.GetBytes($bytes) } finally { $generator.Dispose() }
$token = -join ($bytes | ForEach-Object { $_.ToString('x2') })
[IO.File]::AppendAllText($config, "`r`nCOMANDA_PRINT_AGENT_TOKEN=$token`r`n")
$encoding = New-Object System.Text.UTF8Encoding($false)
[IO.File]::WriteAllText($tokenFile, $token, $encoding)
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls.exe $tokenFile /inheritance:r /grant:r '*S-1-5-18:F' '*S-1-5-32-544:F' "*${sid}:F" | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Falha ao proteger o token do agente.' }
Write-Output "Token salvo em $tokenFile. Reinicie a tarefa ComandaLoja depois de publicar o servidor."
