# Comanda · Frente de loja

Sistema em português para pedidos, cardápio, pagamentos divididos, estoque e fechamento. Interface em **React + TypeScript + Vite**, com React Router, Context API e useReducer. API em Node.js 24 ou superior, com SQLite persistente no computador Linux.

## Executar no VS Code

```sh
npm install
npm run dev
```

Abra **http://localhost:3181**. O Vite recarrega a interface. A API ocupa a porta 3182. Ctrl+C encerra os dois processos. Para alterações do back-end, encerre e execute novamente.

O desenvolvimento usa os cadastros existentes em `dados/comanda.sqlite`, conforme a decisão de manter o projeto e o banco atuais. Testes automatizados usam diretórios temporários.

## Produção local

```sh
npm install
npm run build
npm start
```

Abra **http://localhost:3180**. Depois do build, para iniciar automaticamente com a sessão Linux:

```sh
python3 scripts/instalar-servico.py
systemctl --user status comanda-loja.service
```

No primeiro acesso, crie a conta administrativa pelo localhost. Cadastre funcionários em **Equipe**. Os celulares devem estar na rede da equipe e acessar `http://IP-DO-LINUX:3180`. Consulte o IP com `ip -brief address`. O computador deve permanecer ligado e sem suspensão.

Após alterações, execute `npm run build` e `systemctl --user restart comanda-loja.service`.

## Arquitetura

| Caminho | Responsabilidade |
| --- | --- |
| src/app | Rotas, layout e proteção de acesso |
| src/features | Componentes por funcionalidade |
| src/domain | Interfaces TypeScript e valores |
| src/services | Comunicação HTTP e idempotência |
| src/shared | Componentes e hook de consulta |
| backend/domain | Validações e dia de movimento |
| backend/application | Casos de uso de sessão, pedidos, produtos, estoque e fechamento |
| backend/infrastructure | SQLite, migrações, repositórios e senhas |
| backend/http | Recursos HTTP |
| store.mjs | Composição das dependências e compatibilidade |
| server.mjs | HTTP/HTTPS, rede local, build e backups |

Casos de uso recebem repositórios como dependências e executam sem importar SQLite. Consultas ficam nos repositórios. Componentes React usam serviços tipados. O hook `useResource` controla carregamento, erros, cancelamento e atualização. A sessão usa Context API e reducer com ações tipadas.

O contrato, os exemplos, os formatos, as permissões e os erros estão em [docs/API.md](docs/API.md).

## Atendimento

- Cada funcionário tem sua conta. Pedidos registram o criador, e parcelas registram quem recebeu.
- Pedidos são encontrados pelo nome. Nomes iguais podem identificar pedidos separados.
- Busca e categorias localizam produtos. Quantidade e observação são informadas antes da inclusão.
- Observações diferentes geram itens separados.
- A equipe pode editar e retirar itens dos pedidos abertos. Reduções após pagamento exigem motivo. Um total abaixo do recebido exige estorno prévio.
- Registre cada parcela em Dinheiro, Pix ou Cartão. O saldo zero finaliza o pedido.
- O administrador acessa relatórios, produtos, equipe, estoque, fechamento e exclusão.
- Exclusão exige confirmação e motivo, estorna o restante recebido no movimento atual e devolve as unidades baixadas.
- Remover produto preserva nome e preço nos pedidos anteriores.

## Estoque

Os produtos existentes começam com controle **desativado**. Nenhum saldo foi presumido.

1. Em **Estoque**, use **Configurar**, ative o controle e informe saldo contado, mínimo e motivo.
2. Use **Entrada / saída** para compras, perdas e retiradas. Uma saída acima do saldo é bloqueada.
3. Inclusões em pedidos baixam automaticamente o estoque, mesmo antes do pagamento.
4. Edições ajustam a diferença. Retiradas e exclusões retornam apenas unidades efetivamente baixadas.
5. **Estoque baixo** filtra produtos controlados com saldo menor ou igual ao mínimo.

Pedidos anteriores à ativação conservam os dados. Retirar esses itens não devolve unidades nunca baixadas. O histórico informa produto, quantidade, pedido, usuário, horário e motivo.

## Movimento e relatórios

O corte é à 1h no fuso `America/Maceio`. O administrador pode fechar antes. Fechamentos manuais são preservados e pedidos com saldo seguem abertos. Após desligamento, o corte vencido é aplicado antes de novas operações.

Filtros por dia e mês mostram parcelas e estornos no movimento de cada operação. Pedidos finalizados usam o movimento em que o saldo foi quitado.

## Qualidade

```sh
npm run lint
npm test
npm run build
```

ESLint verifica TypeScript e hooks. Vitest e React Testing Library cobrem validação, interação e sucesso/erro da API simulada. Testes do servidor cobrem permissões, concorrência de pagamentos e estoque, estornos, fechamento e repetição de requisições. O build verifica tipos antes de compilar.

## Publicação e apresentação

O usuário fará a publicação na Vercel. Esta versão executa a API com SQLite em disco no Linux. O build do front-end fica em `dist`.

Hospedar o sistema completo na Vercel requer adaptar a API e usar um banco persistente hospedado. O arquivo SQLite local das Vercel Functions não oferece persistência. Publicar somente o build não disponibiliza a API. React Router também requer fallback para `index.html`, preservando os caminhos da API.

A API pode atender HTTPS direto no Linux com `COMANDA_TLS_KEY` e `COMANDA_TLS_CERT` apontando para certificados válidos fora do repositório. Acesso por domínio externo é habilitado explicitamente com `COMANDA_PUBLIC_HOST`. A configuração padrão restringe à rede local.

Referências oficiais: [Vite na Vercel](https://vercel.com/docs/frameworks/frontend/vite) e [persistência das Functions](https://vercel.com/docs/functions/runtimes#file-system-support).

Na apresentação, use dados fictícios e demonstre login, CRUD de produtos, pedidos com observação, edição, pagamento dividido, estoque e bloqueio de saldo, relatórios e exclusão com estorno. Explique componentes, tipos, rotas, Context API, reducer, hook e testes.

Divisão de responsabilidades e nomes dos integrantes devem refletir contribuições reais. A aceitação do tema e da API como integração entre disciplinas depende do professor.

## Banco e backups

O banco fica em `dados/comanda.sqlite`, com WAL, chaves estrangeiras e transações. Migrações preservam os registros. Há cópias anteriores às migrações em `dados/backups`.

Depois da primeira conta, o servidor gera cópias consistentes por hora. Mantém as últimas 24 horárias e uma por dia até completar 30 dias disponíveis. Nomes automáticos usam UTC. Cópias manuais de migração têm nomes próprios.

Destino adicional em `~/.config/comanda-loja.env`:

```ini
COMANDA_BACKUP_DIR="/media/loja/backup/comanda"
```

O diretório deve existir, estar montado e permitir escrita pelo usuário do serviço. Reinicie o serviço após configurar. Até haver outro dispositivo, os backups ficam no mesmo disco.

Para restaurar, pare o serviço, preserve todo o diretório de dados e recrie `dados` com acesso exclusivo ao usuário. Copie o backup para `dados/comanda.sqlite` com permissão 600. Inicie o serviço e confira o movimento restaurado.

```sh
journalctl --user -u comanda-loja.service -n 50
```
