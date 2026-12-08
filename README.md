# Comanda · Frente de loja

Sistema de atendimento em português para a rede local da loja. O servidor roda em Linux com Node.js 24 ou superior e usa o SQLite incluído no Node. Os arquivos da interface e a imagem também ficam no computador da loja.

## Primeiro acesso

1. No computador Linux, abra **http://localhost:3180** e crie a conta administrativa. A configuração inicial só pode ser concluída pelo endereço local nesse computador.
2. Em **Cardápio**, cadastre cada produto com nome, categoria e preço. Em **Equipe**, crie um usuário individual para cada funcionário.
3. Conecte os celulares à mesma rede da equipe. Abra o endereço IPv4 do computador com a porta 3180. Por exemplo, para o IP 192.168.1.116, use **http://192.168.1.116:3180**. O endereço pode mudar conforme o roteador. No Linux, consulte-o com `ip -brief address`.

O servidor atende clientes da mesma sub-rede IPv4 privada e exige login. Para manter visitantes fora da rede da equipe, use o isolamento de convidados no roteador. O computador deve permanecer ligado e acordado durante o atendimento.

## Atendimento

- Abra um pedido pelo nome do cliente, escolha os produtos e confirme. A busca sugere pedidos existentes e permite abrir pedidos distintos para pessoas com o mesmo nome.
- Qualquer funcionário pode acrescentar itens e receber parcelas. O pedido conserva o criador e cada pagamento conserva o funcionário que o registrou.
- Em **Registrar pagamento**, selecione Dinheiro, Pix ou Cartão e informe quanto foi efetivamente recebido. O registro é manual. O saldo chega a zero no último pagamento.
- Antes do primeiro pagamento, a equipe pode retirar itens. Depois, cabe ao administrador registrar a redução e o motivo. Para devolver um pagamento, abra o pedido e use **Estornar**. O estorno entra como saída no movimento atual, pela forma de pagamento original.
- Retirar o último item de um pedido com valor líquido recebido igual a zero cancela o pedido. Os registros de alterações ficam no banco.

## Movimento e relatórios

Em **Relatórios**, escolha o dia ou o mês. **Recebimentos** mostra as parcelas e os estornos por dia de movimento. **Pedidos finalizados** usa o movimento em que a conta foi quitada.

O movimento muda à 1h no fuso America/Maceio. O administrador também pode usar **Finalizar dia** após conferir os valores. Movimentos fechados manualmente permanecem encerrados. Pedidos em aberto seguem para o próximo movimento. Ao reiniciar, o servidor fecha o movimento vencido com o horário de corte correto antes de registrar novas operações.

## Serviço local

Para instalar ou ativar em um computador com systemd e Node.js 24 ou superior, execute na pasta do projeto:

```sh
python3 scripts/instalar-servico.py
```

O serviço inicia ao entrar na sessão do usuário Linux. Para verificar o estado e os registros:

```sh
systemctl --user status comanda-loja.service
journalctl --user -u comanda-loja.service -n 50
```

Para executar em primeiro plano durante desenvolvimento, use `npm start`. Enquanto o serviço estiver ativo, escolha outra porta e um diretório de dados separado para desenvolvimento. Os testes de regras do caixa usam diretórios temporários e rodam com `npm test`.

## Banco, backup e recuperação

O banco persistente fica em `dados/comanda.sqlite`, com WAL, chaves estrangeiras e gravações transacionais. Depois de criar a conta administrativa, o servidor gera cópias consistentes enquanto está ligado, uma por hora, em `dados/backups/`. Os nomes das cópias usam UTC. São mantidas as 24 cópias horárias mais recentes e uma por dia até completar 30 dias disponíveis.

No momento, os backups ficam no mesmo disco do banco. Quando houver um segundo dispositivo, monte-o em um caminho fixo e crie uma pasta privada de backup nele. Defina o caminho em `~/.config/comanda-loja.env`, por exemplo:

```ini
COMANDA_BACKUP_DIR="/media/loja/backup/comanda"
```

Reinicie com `systemctl --user restart comanda-loja.service`. O diretório externo deve existir e permitir gravação pelo usuário do serviço. Quando o destino fica indisponível, o servidor mantém a cópia local e registra o problema no journal.

Para recuperar uma cópia, pare o serviço, preserve o diretório de dados atual inteiro em outro caminho e recrie o diretório `dados` com acesso exclusivo ao usuário do serviço. Copie o backup escolhido para `dados/comanda.sqlite` no diretório recém-criado, com permissão 600. Inicie o serviço e confira o último movimento restaurado.
