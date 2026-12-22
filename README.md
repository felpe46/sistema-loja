# Comanda · Frente de loja

Sistema em português para pedidos, cardápio, pagamentos divididos e fechamento. Interface em **React + TypeScript + Vite**, com React Router, Context API e useReducer. API em Node.js 24 ou superior, com SQLite persistente neste computador Windows e publicação pelo Cloudflare Tunnel.

## Executar no VS Code

```sh
npm install
npm run dev
```

Abra **http://localhost:3181**. O Vite recarrega a interface e o Node reinicia a API ao alterar os arquivos do back-end. A API ocupa a porta 3182. Ctrl+C encerra os dois processos. Após atualizar a configuração de execução ou as dependências, encerre e execute novamente.

O desenvolvimento usa `dados-dev/`, separado do banco de produção. Testes automatizados usam diretórios temporários. Nunca use a instância de desenvolvimento para receber vendas.

## Produção no Windows

O domínio de produção é **https://pedidos.macburguerdojoaquim.com.br**. O Cloudflare Tunnel encaminha as requisições para `127.0.0.1:3180` neste computador; essa porta interna não aparece na URL pública e não requer abertura no roteador. Banco, chave e configuração ficam em `C:\ProgramData\ComandaLoja`. Depois de `npm install` e `npm run build`, o instalador `scripts/install-windows.ps1` registra a aplicação e o conector para iniciarem com o Windows, sem VS Code ou terminal aberto. Consulte [docs/DOMAIN.md](docs/DOMAIN.md) para instalação, backups, status e recuperação.

No primeiro acesso, crie a conta administrativa pelo localhost e ative o autenticador. Cadastre funcionários em **Equipe** e entregue a senha temporária gerada; cada um define sua senha pessoal antes do atendimento. Depois, funcionários entram apenas com usuário e senha, sem código. A confirmação por código fica reservada ao administrador. Contas anteriores à atualização também precisam trocar a senha no próximo acesso.

A opção **Recuperar conta**, na tela de login, envia ao administrador um link válido por cinco minutos para o email cadastrado. Para funcionários, o administrador usa **Equipe → Redefinir acesso**, que gera uma senha temporária com troca obrigatória.

A tela **Segurança da conta** permite alterar a senha e encerrar sessões. O administrador configura o segundo fator e acessa o histórico de segurança. Senhas têm 8 a 128 caracteres, acessos expiram por inatividade e ações sensíveis pedem confirmação recente. Consulte os prazos, a recuperação e os cuidados com as chaves em [docs/SECURITY.md](docs/SECURITY.md).

O administrador pode confirmar o acesso por email quando sua conta tem um endereço cadastrado. O código vale por cinco minutos. As variáveis SMTP ficam no arquivo protegido `C:\ProgramData\ComandaLoja\comanda-loja.env`. O assistente `node scripts/configurar-email.mjs` solicita a senha de app com entrada oculta para o ambiente do usuário; copie as opções resultantes para o arquivo da produção com acesso de administrador e reinicie a tarefa `ComandaLoja`. A senha de app é criada na [Conta Google](https://myaccount.google.com/apppasswords), com verificação em duas etapas ativa.

## Arquitetura

| Caminho | Responsabilidade |
| --- | --- |
| src/app | Rotas, layout e proteção de acesso |
| src/features | Componentes por funcionalidade |
| src/domain | Interfaces TypeScript e valores |
| src/services | Comunicação HTTP e idempotência |
| src/shared | Componentes e hook de consulta |
| backend/domain | Validações e dia de movimento |
| backend/application | Casos de uso de sessão, pedidos, produtos e fechamento |
| backend/infrastructure | SQLite, migrações, repositórios e senhas |
| backend/http | Recursos HTTP |
| store.mjs | Composição das dependências e compatibilidade |
| server.mjs | HTTP/HTTPS, rede local, build e backups |

Casos de uso recebem repositórios como dependências e executam sem importar SQLite. Consultas ficam nos repositórios. Componentes React usam serviços tipados. O hook `useResource` controla carregamento, erros, cancelamento e atualização. A sessão usa Context API e reducer com ações tipadas.

O contrato, os exemplos, os formatos, as permissões e os erros estão em [docs/API.md](docs/API.md).

## Atendimento

- Cada funcionário tem sua conta. Pedidos registram o criador, e parcelas registram quem recebeu.
- Pedidos são encontrados pelo nome. Nomes iguais podem identificar pedidos separados.
- A tela de pedidos abre em **Delivery**, à esquerda, e mostra **Retirada** à direita. **Novo pedido** já seleciona o tipo da aba aberta. Na aba Delivery, **Pedidos feitos** e **Pedidos despachados** aparecem em seções separadas por uma linha.
- Após criar o pedido, a tela confirma o cadastro e oferece **Imprimir comanda** imediatamente, sem abrir os detalhes. A opção também está disponível no detalhe. A prévia tem 56 mm de largura, destaca o número do pedido em um círculo no canto superior esquerdo e segue a ordem do comprovante: itens, cliente, endereço da entrega, subtotal, taxa, total e forma de pagamento. O botão **Imprimir** abre as opções do navegador para escolher a impressora ou salvar como PDF. O conteúdo é centralizado na largura útil de 72 mm da AppTech.
- A impressão usa a fila disponível no dispositivo que abre a comanda. A antiga fila **AppTech-Q851L** do Linux não foi migrada automaticamente para o Windows; instale e selecione a impressora neste computador se ele for usado para imprimir.
- Busca e categorias localizam produtos. Quantidade e observação são informadas antes da inclusão.
- Observações diferentes geram itens separados.
- A equipe pode editar e retirar itens dos pedidos abertos. Reduções após pagamento exigem motivo. Um total abaixo do recebido exige estorno prévio.
- No atendimento local, registre cada parcela em Dinheiro, Pix ou Cartão. O saldo zero finaliza o pedido.
- No delivery, é obrigatório escolher **Pix**, **Dinheiro** ou **Cartão** antes de confirmar o pedido. Ao escolher **Dinheiro**, pode-se informar o valor do troco; ele aparece logo abaixo do total na comanda. A forma escolhida fica salva e aparece na comanda, mas não registra um recebimento no caixa. Pedidos antigos sem essa informação mostram **Não informado**. Os cartões mostram endereço, telefone e total. **Despachar pedido** finaliza a entrega e move o cartão para **Pedidos despachados**, sem abrir o WhatsApp nem oferecer um link de mensagem.
- A opção de mensagem do WhatsApp está temporariamente oculta. Sua configuração anterior permanece salva para uma possível retomada. O despacho não cria um recebimento no caixa e preserva eventuais pagamentos antigos.
- Na aba **Salão**, escolha os itens e confirme com o nome do cliente. Cada confirmação ou acréscimo vai automaticamente para a fila da térmica da loja. O pagamento pode ser integral ou dividido. Se houver acréscimos após a quitação, o mesmo pedido reabre com o saldo adicional e preserva os recebimentos anteriores.
- No Salão, a lista de pendências e a seção **Comandas** do pedido mostram o estado do envio. Use **Reimprimir** para obter outra via de uma operação já enviada ou com resultado incerto. Use **Tentar novamente** se o envio tiver falhado.
- Funcionários acessam **Pedidos Finalizados** para buscar comandas quitadas por nome ou número e consultar seus itens e recebimentos. Pedidos quitados são somente para consulta nesse perfil; relatórios e alterações administrativas continuam restritos ao administrador.
- O administrador acessa relatórios, produtos, equipe, fechamento e exclusão.
- Em **Equipe**, o administrador pode remover um funcionário após confirmação. O acesso é bloqueado e as sessões são encerradas, preservando a autoria dos pedidos e recebimentos. A conta administrativa não pode ser removida.
- A tela **Equipe** possui duas partes: **Usuários ativos**, com o cadastro de novos funcionários, e **Usuários inativos**, com a opção **Reativar** em cada conta removida. A reativação gera uma senha temporária válida por uma hora e move a conta de volta para os ativos, preservando nome, identidade e histórico. O cadastro de novos funcionários não reutiliza logins ativos ou inativos.
- A exclusão administrativa exige confirmação e motivo e remove o pedido permanentemente, com itens, pagamentos e alterações. O ID interno fica disponível para o próximo pedido. Excluir um pedido com pagamentos altera os totais de relatórios anteriores.
- Remover produto preserva nome e preço nos pedidos anteriores.

## Movimento e relatórios

O corte é à 1h no fuso `America/Maceio`. O administrador pode fechar antes. Fechamentos manuais são preservados e pedidos com saldo seguem abertos. Após desligamento, o corte vencido é aplicado antes de novas operações.

O filtro **De / Até** consulta um intervalo inclusivo de datas em formato brasileiro. Datas iguais mostram apenas o dia escolhido. A consulta **Por mês** continua disponível. Os filtros mostram parcelas e estornos no movimento de cada operação. Pedidos finalizados usam o movimento da quitação ou do despacho.

O relatório mostra **Total vendido** com balcão e delivery finalizados e distribui o valor por Dinheiro, Pix e Cartão. Para deliveries sem recebimento registrado, usa a forma combinada no pedido. **Recebido em caixa** continua separado e considera apenas os lançamentos e estornos efetivos. O fechamento do dia usa o valor recebido em caixa.

Os filtros permitem datas até hoje e meses até o mês atual, seguindo o calendário de Maceió. O bloqueio de períodos futuros é aplicado tanto na tela quanto na API.

## Qualidade

```sh
npm run lint
npm test
npm run build
```

ESLint verifica TypeScript e hooks. Vitest e React Testing Library cobrem validação, interação e sucesso/erro da API simulada. Testes do servidor cobrem permissões, concorrência de pagamentos, estornos, fechamento e repetição de requisições. O build verifica tipos antes de compilar.

## Publicação e apresentação

O front-end compilado em `dist` é servido pela mesma API Node.js que usa o banco persistente no Windows. O Tunnel permanente e o DNS publicam o domínio sem expor a porta interna. Atualizações do código exigem `npm run lint`, `npm test`, `npm run build` e reinício da tarefa `ComandaLoja`. Consulte [docs/DOMAIN.md](docs/DOMAIN.md).

O histórico das versões fica em [CHANGELOG.md](CHANGELOG.md). O processo de lançamento está em [docs/RELEASES.md](docs/RELEASES.md).

### Ativar a impressão automática do Salão no Windows

Quando o servidor fica fora da loja e a térmica está no computador do delivery, use o [agente de impressão](docs/PRINT-AGENT.md). Ele busca as comandas pela conexão HTTPS do site e imprime na fila do Windows da loja. A configuração abaixo serve para uma térmica conectada ao próprio servidor.

1. Instale a única térmica da loja no computador que executa o servidor. Em PowerShell, consulte o nome exato com `Get-Printer | Select-Object Name, DriverName, PortName`. Nas preferências do driver, configure o rolo e o corte conforme o equipamento.
2. No arquivo protegido `C:\ProgramData\ComandaLoja\comanda-loja.env`, configure a fila validada e a largura do rolo, em milímetros. O exemplo usa largura de 80 mm.

   ```ini
   COMANDA_THERMAL_PRINTER="Nome exato da fila da térmica"
   COMANDA_THERMAL_WIDTH_MM=80
   ```

   Para rolo de 58 mm, use `58`. A aplicação espera que o driver ofereça um formulário compatível com a largura escolhida.
3. Após publicar a versão, reinicie a tarefa **ComandaLoja**. Verifique a saída de uma comanda de teste criada a partir de um celular, com a conta `SYSTEM` executando a tarefa e sem sessão interativa aberta no computador.

A fila do Salão é gravada no banco do sistema. Se a configuração estiver ausente, os trabalhos aguardam. O adaptador encaminha com a fila escolhida pelo nome para o driver via [PrintDocument](https://learn.microsoft.com/en-us/dotnet/api/system.drawing.printing.printdocument). Quando o Windows aceita o trabalho, a tela mostra **Enviada à impressora**. Confira a saída física se ela estiver atrasada. A versão de desenvolvimento mantém o envio ao equipamento desativado.

Na apresentação, use dados fictícios e demonstre login, CRUD de produtos, pedidos com observação, edição, pagamento dividido, relatórios e exclusão com estorno. Explique componentes, tipos, rotas, Context API, reducer, hook e testes.

Divisão de responsabilidades e nomes dos integrantes devem refletir contribuições reais. A aceitação do tema e da API como integração entre disciplinas depende do professor.

## Banco e backups

O banco de produção fica em `C:\ProgramData\ComandaLoja\dados\comanda.sqlite`, com WAL, chaves estrangeiras e transações. A chave correspondente fica no mesmo diretório. O antigo `dados/` do repositório foi preservado como arquivo de migração e não deve receber vendas.

Depois da primeira conta, o servidor gera cópias consistentes por hora. Mantém as últimas 24 horárias e uma por dia até completar 30 dias disponíveis. Nomes automáticos usam UTC. Cópias manuais de migração têm nomes próprios.

Destino adicional em `C:\ProgramData\ComandaLoja\comanda-loja.env`:

```ini
COMANDA_BACKUP_DIR=D:/ComandaLojaBackup
```

O disco `D:` é fisicamente separado do SSD do sistema, mas está no mesmo computador. A tarefa diária `ComandaLojaBackup` grava banco e `security.key` juntos nesse destino. Mantenha ainda uma cópia externa para perda do computador inteiro.

Para restaurar, pare a tarefa `ComandaLoja`, preserve todo o diretório de dados e restaure o par `comanda.sqlite` e `security.key` da mesma pasta datada. Confirme integridade, login e movimento antes de liberar pedidos. Veja [docs/SECURITY.md](docs/SECURITY.md).

O log da aplicação fica em `C:\ProgramData\ComandaLoja\server.log`; o serviço `cloudflared` registra eventos no Visualizador de Eventos do Windows.
