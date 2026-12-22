# Histórico de versões

As alterações de cada lançamento ficam registradas aqui. Mudanças ainda não lançadas devem entrar em **Não lançado**.

## Não lançado

## 1.4.1 — 2026-12-21

- Cadastro e reativação de funcionários sem confirmação adicional de identidade para o administrador autenticado.
- Correção da execução do script de impressão térmica no Windows.

## 1.4.0 — 2026-12-21

- Agente Windows para imprimir comandas do Salão no computador da loja, com credencial própria, fila persistente, confirmação e instalação automatizada.

## 1.3.0 — 2026-12-21

- Pedidos do Salão com identificação pelo nome, acréscimos após a confirmação e pagamento a qualquer momento.
- Fila de comandas automáticas para a impressora térmica configurada no computador da loja, com estado e reimpressão no pedido.
- Interface do Salão adaptada para celulares e selecionada por padrão em telas móveis.
- Email e recuperação por email reservados ao administrador; acesso dos funcionários por usuário e senha.

## 1.2.0 — 2026-12-21

- Sincronização dos pedidos por SSE no painel, nos detalhes, no editor e no histórico.
- Indicador de conexão, retomada automática e consultas de contingência quando a transmissão está indisponível.

## 1.1.0 — 2026-12-21

- Histórico com 50 pedidos por página e busca por nome ou número em todas as páginas. Relatórios muito grandes solicitam um intervalo menor.
- Cache de arquivos estáticos versionados e da imagem do login.
- Painel de pedidos com uma consulta a cada cinco segundos, resposta reduzida quando nada muda e atualização ao despachar ou voltar à aba.

## 1.0.0 — 2026-12-20

- Pedidos de delivery e retirada, comandas, pagamentos, fechamento do movimento e relatórios.
- Despachos do dia de movimento separados do histórico; numeração visível dos pedidos reinicia à 1h.
- Contas da equipe, confirmação administrativa, recuperação de acesso e auditoria de segurança.
- Publicação no Windows pelo Cloudflare Tunnel, com banco SQLite persistente e cópias de segurança.
