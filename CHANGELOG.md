# Histórico de versões

As alterações de cada lançamento ficam registradas aqui. Mudanças ainda não lançadas devem entrar em **Não lançado**.

## Não lançado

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
