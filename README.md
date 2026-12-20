# Comanda · Frente de loja

Sistema em português para pedidos, cardápio, pagamentos divididos e fechamento. Interface em **React + TypeScript + Vite**, com React Router, Context API e useReducer. API em Node.js 24 ou superior, com SQLite persistente no computador Linux.

## Executar no VS Code

```sh
npm install
npm run dev
```

Abra **http://localhost:3181**. O Vite recarrega a interface e o Node reinicia a API ao alterar os arquivos do back-end. A API ocupa a porta 3182. Ctrl+C encerra os dois processos. Após atualizar a configuração de execução ou as dependências, encerre e execute novamente.

O desenvolvimento usa os cadastros existentes em `dados/comanda.sqlite`, conforme a decisão de manter o projeto e o banco atuais. Testes automatizados usam diretórios temporários.

## Produção local

```sh
npm install
npm run build
npm start
```

Para iniciar automaticamente com a sessão Linux após o build:

```sh
python3 scripts/instalar-servico.py
systemctl --user status comanda-loja.service
```

Configure o HTTPS local sem domínio e instale a confiança no Linux e nos celulares seguindo [docs/SECURITY.md](docs/SECURITY.md). O comando `node scripts/configurar-https.mjs` prepara os certificados e o ambiente do serviço. Depois abra **https://localhost:3180** no Linux ou `https://IP-DO-LINUX:3180` nos celulares da mesma rede. Consulte o IP com `ip -brief address`. O computador deve permanecer ligado e sem suspensão.

No primeiro acesso, crie a conta administrativa pelo localhost e ative o autenticador. Cadastre funcionários em **Equipe** e entregue a senha temporária gerada; cada um define sua senha pessoal antes do atendimento. Depois, funcionários entram apenas com usuário e senha, sem código. A confirmação por código fica reservada ao administrador. Contas anteriores à atualização também precisam trocar a senha no próximo acesso.

A opção **Recuperar conta**, na tela de login, envia um link válido por cinco minutos para administradores e funcionários com email cadastrado. O administrador cadastra ou corrige os emails da equipe em **Equipe**.

A tela **Segurança da conta** permite alterar a senha e encerrar sessões. O administrador configura o segundo fator e acessa o histórico de segurança. Senhas têm 8 a 128 caracteres, acessos expiram por inatividade e ações sensíveis pedem confirmação recente. Consulte os prazos, a recuperação e os cuidados com as chaves em [docs/SECURITY.md](docs/SECURITY.md).

O administrador pode confirmar o acesso por email quando sua conta tem um endereço cadastrado. O código vale por cinco minutos. Para enviar mensagens, configure no arquivo local `~/.config/comanda-loja.env` as variáveis `COMANDA_SMTP_HOST`, `COMANDA_SMTP_PORT` (465 ou 587), `COMANDA_SMTP_USER`, `COMANDA_SMTP_PASSWORD` e `COMANDA_EMAIL_FROM`, com as credenciais fornecidas pelo serviço de email. O envio usa TLS. Reinicie a API após preencher a configuração.

Para configurar envio pelo Gmail com senha de app, execute `python3 scripts/configurar-email.py --email fl205286@gmail.com`. O assistente pede a senha com entrada oculta, valida o login SMTP e salva as configurações locais com permissão 600. Depois reinicie a API. A senha de app é criada na [Conta Google](https://myaccount.google.com/apppasswords), com a verificação em duas etapas ativa.

Após alterações, execute `npm run build` e `systemctl --user restart comanda-loja.service`.

Para usar **https://pedidos.macburguerdojoaquim.com.br** sem informar a porta, siga [docs/DOMAIN.md](docs/DOMAIN.md). O instalador prepara um socket systemd na porta 443, mantendo a aplicação como usuário comum e o acesso restrito à rede. A ativação exige sudo; o certificado público e o DNS precisam estar configurados. Após instalar esse modo, os comandos de serviço usam `sudo systemctl`, conforme o guia. Com o DNS ativo, o assistente `scripts/configurar-certificado-publico.py` emite o certificado reconhecido pelos celulares e instala a renovação automática; o token restrito da Cloudflare é informado com entrada oculta no terminal, conforme o mesmo guia.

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
- A AppTech Q851L USB está configurada neste computador como **AppTech-Q851L**, usando driver POS de 80 mm, largura útil de 72 mm e corte parcial ao final da comanda. Na janela de impressão, selecione essa fila. A configuração é mantida pelo CUPS.
- Busca e categorias localizam produtos. Quantidade e observação são informadas antes da inclusão.
- Observações diferentes geram itens separados.
- A equipe pode editar e retirar itens dos pedidos abertos. Reduções após pagamento exigem motivo. Um total abaixo do recebido exige estorno prévio.
- No atendimento local, registre cada parcela em Dinheiro, Pix ou Cartão. O saldo zero finaliza o pedido.
- No delivery, é obrigatório escolher **Pix**, **Dinheiro** ou **Cartão** antes de confirmar o pedido. Ao escolher **Dinheiro**, pode-se informar o valor do troco; ele aparece logo abaixo do total na comanda. A forma escolhida fica salva e aparece na comanda, mas não registra um recebimento no caixa. Pedidos antigos sem essa informação mostram **Não informado**. Os cartões mostram endereço, telefone e total. **Despachar pedido** finaliza a entrega e move o cartão para **Pedidos despachados**, sem abrir o WhatsApp nem oferecer um link de mensagem.
- A opção de mensagem do WhatsApp está temporariamente oculta. Sua configuração anterior permanece salva para uma possível retomada. O despacho não cria um recebimento no caixa e preserva eventuais pagamentos antigos.
- Funcionários acessam **Pedidos Finalizados** para buscar comandas quitadas por nome ou número e consultar seus itens e recebimentos. Pedidos quitados são somente para consulta nesse perfil; relatórios e alterações administrativas continuam restritos ao administrador.
- O administrador acessa relatórios, produtos, equipe, fechamento e exclusão.
- Em **Equipe**, o administrador pode remover um funcionário após confirmação. O acesso é bloqueado e as sessões são encerradas, preservando a autoria dos pedidos e recebimentos. A conta administrativa não pode ser removida.
- A tela **Equipe** possui duas partes: **Usuários ativos**, com o cadastro de novos funcionários, e **Usuários inativos**, com a opção **Reativar** em cada conta removida. A reativação gera uma senha temporária válida por uma hora e move a conta de volta para os ativos, preservando nome, identidade e histórico. O cadastro de novos funcionários não reutiliza logins ativos ou inativos.
- A exclusão administrativa exige confirmação e motivo e remove o pedido permanentemente, com itens, pagamentos e alterações. O número fica disponível para o próximo pedido. Excluir um pedido com pagamentos altera os totais de relatórios anteriores.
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

O usuário fará a publicação na Vercel. Esta versão executa a API com SQLite em disco no Linux. O build do front-end fica em `dist`.

Hospedar o sistema completo na Vercel requer adaptar a API e usar um banco persistente hospedado. O arquivo SQLite local das Vercel Functions não oferece persistência. Publicar somente o build não disponibiliza a API. React Router também requer fallback para `index.html`, preservando os caminhos da API.

A API pode atender HTTPS direto no Linux com `COMANDA_TLS_KEY` e `COMANDA_TLS_CERT` apontando para certificados válidos fora do repositório. Acesso por domínio externo é habilitado explicitamente com `COMANDA_PUBLIC_HOST`. A configuração padrão restringe à rede local.

Referências oficiais: [Vite na Vercel](https://vercel.com/docs/frameworks/frontend/vite) e [persistência das Functions](https://vercel.com/docs/functions/runtimes#file-system-support).

Na apresentação, use dados fictícios e demonstre login, CRUD de produtos, pedidos com observação, edição, pagamento dividido, relatórios e exclusão com estorno. Explique componentes, tipos, rotas, Context API, reducer, hook e testes.

Divisão de responsabilidades e nomes dos integrantes devem refletir contribuições reais. A aceitação do tema e da API como integração entre disciplinas depende do professor.

## Banco e backups

O banco fica em `dados/comanda.sqlite`, com WAL, chaves estrangeiras e transações. Migrações preservam os registros. Há cópias anteriores às migrações em `dados/backups`.

Depois da primeira conta, o servidor gera cópias consistentes por hora. Mantém as últimas 24 horárias e uma por dia até completar 30 dias disponíveis. Nomes automáticos usam UTC. Cópias manuais de migração têm nomes próprios.

Destino adicional em `~/.config/comanda-loja.env`:

```ini
COMANDA_BACKUP_DIR="/media/loja/backup/comanda"
```

O diretório deve existir, estar montado e permitir escrita pelo usuário do serviço. Reinicie o serviço após configurar. Até haver outro dispositivo, os backups ficam no mesmo disco.

Para restaurar, pare o serviço, preserve todo o diretório de dados e recrie `dados` com acesso exclusivo ao usuário. Copie o backup para `dados/comanda.sqlite` e restaure também a chave correspondente `dados/security.key`, ambos com permissão 600. Preserve a autoridade HTTPS local e sua chave privada. Inicie o serviço e confira o acesso e o movimento restaurado. Veja [docs/SECURITY.md](docs/SECURITY.md).

```sh
journalctl --user -u comanda-loja.service -n 50
```
