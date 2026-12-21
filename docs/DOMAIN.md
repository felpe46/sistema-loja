# Publicação no Windows com Cloudflare Tunnel

Endereço público: **https://pedidos.macburguerdojoaquim.com.br**. O Windows executa a aplicação e o SQLite persistente. O `cloudflared` estabelece uma conexão de saída com a Cloudflare; a porta interna 3180 escuta somente `127.0.0.1`. Não crie redirecionamento de porta no roteador.

## Arquivos de produção

| Caminho | Conteúdo |
| --- | --- |
| `C:\ProgramData\ComandaLoja\dados` | `comanda.sqlite`, WAL e `security.key` |
| `C:\ProgramData\ComandaLoja\comanda-loja.env` | Configuração da aplicação e SMTP |
| `C:\ProgramData\ComandaLoja\cloudflared` | Executável, `config.yml` e credencial do Tunnel |
| `C:\ProgramData\ComandaLoja\server.log` | Saída da aplicação |
| `D:\ComandaLojaBackup` | Cópias consistentes do banco e da chave em outro disco físico |

Restrinja esses diretórios ao usuário administrador da loja, `SYSTEM` e Administradores. Nunca coloque banco, chaves, credenciais do Tunnel ou arquivos `.env` no repositório.

## Configuração da aplicação

O arquivo de ambiente da produção define:

```ini
COMANDA_DATA=C:/ProgramData/ComandaLoja/dados
COMANDA_HOST=127.0.0.1
COMANDA_TUNNEL_HOST=pedidos.macburguerdojoaquim.com.br
COMANDA_BACKUP_DIR=D:/ComandaLojaBackup
PORT=3180
```

O servidor recusa o modo Tunnel se estiver vinculado a outro endereço ou se houver HTTPS direto configurado. Para requisições do domínio público, aceita apenas a conexão local do conector com `CF-Connecting-IP` único e `X-Forwarded-Proto: https`. Usa o IP informado pela Cloudflare para auditoria e limites de tentativas e ignora `X-Forwarded-For`, que pode conter valores enviados pelo cliente. A Cloudflare sobrescreve `CF-Connecting-IP` e `X-Forwarded-Proto` antes de entregá-los ao Tunnel. Cookies públicos recebem `Secure`, e a API mantém as verificações de origem e CSRF. O acesso local de administração usa `http://127.0.0.1:3180`.

## Serviços

Em PowerShell elevado, após o banco e a chave estarem no diretório de produção e depois de `npm run build`:

```powershell
.\scripts\install-windows.ps1 -Start
```

O instalador registra `ComandaLoja` no Agendador de Tarefas para iniciar como `SYSTEM` ao ligar o computador, `ComandaLojaBackup` para fazer uma cópia diária às 03:30, `ComandaLojaPostBootCheck` para registrar o resultado da recuperação após ligar, e `cloudflared` como serviço automático do Windows. A checagem grava `C:\ProgramData\ComandaLoja\postboot.json`. A configuração do `cloudflared` encaminha somente o hostname público para `http://127.0.0.1:3180` e devolve 404 para outros hostnames. O registro DNS `pedidos` deve ser um CNAME para o ID do Tunnel; o comando de criação/atualização é `cloudflared tunnel route dns --overwrite-dns <ID> pedidos.macburguerdojoaquim.com.br`.

Para consultar:

```powershell
Get-ScheduledTask ComandaLoja,ComandaLojaBackup | Select-Object TaskName,State
Get-ScheduledTaskInfo ComandaLoja,ComandaLojaBackup
Get-Service cloudflared
Get-NetTCPConnection -State Listen | Where-Object LocalPort -eq 3180
Invoke-WebRequest https://pedidos.macburguerdojoaquim.com.br/api/session
```

As consultas às tarefas podem exigir PowerShell elevado. A porta 3180 deve mostrar apenas `127.0.0.1`. O `cloudflared tunnel info <ID>` mostra os conectores ativos. Depois de atualizar o código, execute testes e build, e reinicie a tarefa `ComandaLoja` em PowerShell elevado.

Se o domínio deixar de resolver, confira o registro no DNS autoritativo e na zona da Cloudflare antes de reiniciar a aplicação:

```powershell
Resolve-DnsName pedidos.macburguerdojoaquim.com.br -Server marty.ns.cloudflare.com -Type A
Resolve-DnsName pedidos.macburguerdojoaquim.com.br -Server 1.1.1.1 -Type A
```

O registro deve ser um CNAME com proxy ativo para `5a104c05-07ab-4f09-aa1f-955544c094f1.cfargotunnel.com`. Se tiver sido apagado, restaure com o comando `cloudflared tunnel route dns --overwrite-dns` acima e consulte **Cloudflare > Settings > Audit logs** para identificar a alteração. Respostas negativas podem continuar no cache de alguns resolvedores por alguns minutos após a restauração.

## Corte e backups

Antes de ativar o novo endereço, interrompa os pedidos no servidor anterior. Faça uma cópia SQLite consistente e transfira `security.key` da mesma instalação. Preserve qualquer banco existente no Windows antes de substituí-lo. Só ative o Tunnel com uma única cópia definitiva. O arquivo antigo em `dados/` do repositório é um arquivo de migração; `npm run dev` usa `dados-dev/` e não deve atender vendas.

O servidor faz snapshots SQLite por hora em `C:\ProgramData\ComandaLoja\dados\backups` e `D:\ComandaLojaBackup`. A tarefa diária executa `scripts/backup-persistent.mjs` e grava juntos banco, `security.key` e hashes SHA-256 em uma pasta datada. O disco `D:` é fisicamente separado do SSD `C:`, mas permanece no mesmo computador; mantenha também uma cópia em disco externo ou destino remoto protegido para sobreviver a perda, furto ou dano do computador inteiro.

Para restaurar, pare `ComandaLoja`, preserve todo o diretório `dados`, restaure o par banco/chave de uma mesma pasta datada e confira `PRAGMA integrity_check` e os hashes do manifesto. Depois inicie a tarefa e confirme login e movimento antes de liberar pedidos.

Verifique a publicação pelo celular com Wi-Fi desligado. Faça login e confira pedidos, pagamentos existentes e relatórios sem criar vendas fictícias. A impressão pelo navegador depende da impressora configurada no dispositivo que abre a comanda.

Referências: [Cloudflare Tunnel no Windows](https://developers.cloudflare.com/tunnel/features/locally-managed-tunnels/as-a-service/windows/), [cabeçalhos de IP da Cloudflare](https://developers.cloudflare.com/fundamentals/reference/http-headers/).
