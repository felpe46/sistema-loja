# Impressão do Salão no computador da loja

O servidor do site pode permanecer fora do estabelecimento. Cada pedido do Salão e cada acréscimo cria uma comanda na fila persistente do servidor. O agente instalado no computador do delivery busca a comanda pelo domínio HTTPS e a envia à impressora térmica instalada no Windows. O celular não precisa acessar a impressora.

O agente não usa a conta da Clara no site. Ele tem um token exclusivo que só permite buscar e confirmar comandas. O computador da loja precisa ficar ligado, conectado à internet e com a sessão do usuário do Windows configurado para a tarefa aberta. Bloquear a tela não encerra a tarefa; sair da conta do Windows encerra. Trabalhos aguardam na fila enquanto o computador estiver indisponível.

## 1. Preparar o servidor

Publique o código atualizado do servidor e faça uma cópia consistente do banco antes de reiniciar `ComandaLoja`, seguindo [RELEASES.md](RELEASES.md). Em PowerShell elevado no computador do servidor, execute:

```powershell
.\scripts\prepare-print-agent-server.ps1
```

O comando acrescenta `COMANDA_PRINT_AGENT_TOKEN` ao arquivo protegido `C:\ProgramData\ComandaLoja\comanda-loja.env` e salva o mesmo token em `C:\ProgramData\ComandaLoja\print-agent.token`. Guarde esse token: ele será solicitado na instalação na loja. Transfira-o por um meio privado e não o envie por mensagens da equipe nem o coloque no repositório.

Se a impressão local do servidor já estiver configurada, retire `COMANDA_THERMAL_PRINTER` daquele arquivo. Quando o token de agente estiver configurado, o servidor deixa de consumir a fila localmente. Reinicie a tarefa `ComandaLoja` depois de publicar o código e configurar o token. O site deve continuar respondendo antes de prosseguir.

## 2. Preparar o computador do delivery

1. Conecte a térmica por USB ou Wi-Fi e instale o driver no Windows. Configure o rolo e o corte no driver. O usuário do Windows que executará o agente deve conseguir imprimir nessa fila.
2. Abra PowerShell e consulte `Get-Printer | Select-Object Name,DriverName,PortName`. Anote o nome **exato** da térmica e confirme se o rolo é de 58 ou 80 mm. Não escolha a Epson L1250 nem uma impressora PDF.
3. Instale Node.js 24 ou superior para **todos os usuários** do Windows. Confirme com `node --version`. O instalador espera `C:\Program Files\nodejs\node.exe`.
4. Deixe a conta do Windows usada no delivery conectada. O parâmetro `RunAsUser` abaixo é uma conta **do Windows**, não o login da Clara no site.

No computador onde o código foi preparado, crie o pacote sem banco nem credenciais:

```powershell
.\scripts\package-print-agent.ps1 -Output "$env:TEMP\ComandaPrintAgent.zip"
```

Copie o ZIP para o computador do delivery e extraia-o. Abra um PowerShell **como administrador** na pasta extraída e execute, substituindo o nome da fila e a largura:

```powershell
.\scripts\install-print-agent.ps1 -PrinterName 'NOME EXATO DA TÉRMICA' -WidthMm 80 -RunAsUser 'NOME-DO-PC\Clara'
```

Se o instalador estiver sendo executado na própria conta do Windows que usa a impressora, `-RunAsUser` pode ser omitido. O instalador pede o token de forma oculta, instala os arquivos em `C:\ProgramData\ComandaPrintAgent` e registra a tarefa `ComandaPrintAgent` para iniciar ao entrar na conta do Windows. A configuração do agente fica restrita a essa conta, Administradores e SYSTEM.

## 3. Testar antes de usar

No computador da loja, envie um teste local sem criar pedido:

```powershell
& 'C:\ProgramData\ComandaPrintAgent\scripts\test-print-agent.ps1'
```

Confira **fisicamente** o papel. Se não sair, verifique a fila, o driver, o rolo e o log em `C:\ProgramData\ComandaPrintAgent\agent.log`. Depois, faça um pedido controlado do Salão pelo celular e acrescente um item: devem sair duas comandas diferentes. Na página do pedido, confira os estados em **Comandas**. `Enviada à impressora` significa que o Windows aceitou o trabalho; a saída física ainda precisa ser conferida.

Se a internet ou o computador da loja cair, as comandas permanecem na fila. Se houver dúvida sobre um trabalho já enviado ao Windows, o sistema o marca como incerto para conferência e reimpressão manual. Evite abrir duas instalações do agente com o mesmo token.

Para diagnosticar a tarefa, use `Get-ScheduledTask ComandaPrintAgent` e `Get-ScheduledTaskInfo ComandaPrintAgent`. Após trocar a impressora, executar novamente o instalador atualiza a fila e a largura. Para revogar o agente, desative a tarefa na loja e troque o token no servidor e na instalação.
