# Contrato da API Comanda

Todos os caminhos usam o prefixo `/api`. Corpos são JSON. O cookie `comanda_session` é HttpOnly e SameSite=Strict, com Secure sob HTTPS. Valores monetários são inteiros em centavos. IDs são inteiros estáveis. Datas de eventos são timestamps Unix em milissegundos. Dias de movimento são `AAAA-MM-DD` em `America/Maceio`.

## Sessão

| Método e caminho | Corpo | Resposta | Acesso |
| --- | --- | --- | --- |
| GET /session | — | {user,setup,local} | Público na rede permitida |
| POST /setup | {name,login,password} | {user} e cookie | Primeiro acesso, pelo localhost |
| POST /login | {login,password} | {user} e cookie | Público na rede permitida |
| POST /logout | {} | {} | Autenticado |

Usuário contém `id,name,login,role`. Perfis são `admin` e `staff`. Login tem 2 a 40 letras sem acento, números, pontos, hífens ou sublinhados. Cadastro exige senha de 8 a 128 caracteres.

## Produtos e funcionários

| Método e caminho | Corpo | Resposta | Acesso |
| --- | --- | --- | --- |
| GET /products | — | Produtos ativos | Autenticado |
| GET /products/:id | — | Produto | Administrador |
| POST /products | {name,category,price} | {} | Administrador |
| PATCH /products/:id | {name,category,price} | {} | Administrador |
| DELETE /products/:id | {} | {} | Administrador |
| GET /staff | — | Contas sem senhas | Administrador |
| POST /staff | {name,login,password} | Usuário criado | Administrador |
| DELETE /staff/:id | {} | {} | Administrador |

A remoção de funcionário desativa a conta, revoga todas as sessões e bloqueia novos logins. O histórico de pedidos, recebimentos e alterações mantém a identificação do responsável. A conta administrativa não pode ser removida. O login da conta removida permanece reservado para preservar sua identidade. A repetição com a mesma chave retorna sucesso; uma nova operação contra uma conta já removida retorna conflito.

Produto contém `id,name,category,price`. Nome tem até 80 caracteres, categoria até 50 e preço é positivo. A remoção desativa o cadastro e preserva os itens dos pedidos.

## Pedidos e itens

| Método e caminho | Corpo | Resposta | Acesso |
| --- | --- | --- | --- |
| GET /orders | — | Pedidos abertos | Autenticado |
| GET /orders?status=closed | — | Pedidos quitados, do mais recente para o mais antigo | Autenticado |
| GET /orders/:id | — | Detalhes | Abertos e quitados para a equipe. Cancelados e excluídos para administrador ou participante |
| POST /orders | {customer,items:[{product,price,qty,notes}]} | {id} | Autenticado |
| PATCH /orders/:id | {version,customer} | {id,status} | Administrador |
| DELETE /orders/:id | {version,reason} | {id,status} | Administrador |
| POST /orders/:id/items | {items:[{product,price,qty,notes}]} | {id,status} | Funcionário em aberto. Administrador também em quitado |
| PATCH /orders/:id/items/:line | {version,qty,notes,reason?} | {id,status} | Mesmas permissões da inclusão |
| DELETE /orders/:id/items/:line | {version,qty,reason?} | {id,status} | Mesmas permissões da edição |

Pedido contém `id,customer,creator,creator_name,opened,status,finished,finish_day,version,total,paid,balance`. Detalhes acrescentam `lines,payments,changes`. Linhas contêm `id,order_id,product,name,price,qty,notes`. Status são `open`, `closed`, `cancelled` e `deleted`.

Funcionários consultam os pedidos quitados pela tela **Pedidos Finalizados**, inclusive os atendidos por outros membros da equipe. A listagem não contém pedidos abertos, cancelados ou excluídos. As consultas de detalhes não liberam edição de pedidos quitados, estornos, exclusão nem relatórios para funcionários. O filtro `status` aceita apenas `open` e `closed`; outros valores retornam 400.

Nome do cliente tem até 80 caracteres e observação até 500. Quantidade de inclusão é de 1 a 999, com no máximo 200 itens por requisição. O preço informado deve coincidir com o cadastro ativo. Itens existentes conservam o preço histórico. Observações diferentes geram linhas distintas.

Edição e exclusão enviam a versão obtida na última consulta. Redução após recebimento exige motivo. Se o novo total ficar abaixo do recebido, é necessário estornar o excedente primeiro. Exclusão estorna o saldo líquido recebido no movimento atual. O histórico é preservado.

## Recebimentos e fechamento

| Método e caminho | Corpo ou parâmetro | Resposta | Acesso |
| --- | --- | --- | --- |
| POST /orders/:id/payments | {balance,amount,method} | {id,status} | Funcionário em aberto |
| POST /orders/:id/payments/:payment/refund | {amount,reason} | {id,status} | Administrador |
| GET /reports?period=AAAA-MM-DD | Dia | {period,days,orders,payments} | Administrador |
| GET /reports?period=AAAA-MM | Mês | Mesmo formato | Administrador |
| GET /reports?from=AAAA-MM-DD&to=AAAA-MM-DD | Intervalo inclusivo | {period,from,to,days,orders,payments} | Administrador |
| POST /days/close | {day,last} | {} | Administrador |

Formas são `Dinheiro`, `Pix` e `Cartão`. Parcela é positiva e cabe no saldo atual enviado como `balance`. Cada pagamento registra quem recebeu. `last` é o maior ID de pagamento ou estorno do movimento, ou zero quando vazio. Um recebimento após a conferência faz o fechamento falhar com conflito.

`days` contém `day,closed,mode,operator,total,cash,pix,card`. Parcelas e estornos contam no movimento da operação. Pedidos finalizados usam `finish_day`. Fechamento automático ocorre à 1h. Pedidos com saldo seguem abertos.

Relatórios aceitam um período (`period`) ou as duas datas (`from` e `to`). O intervalo inclui os dias inicial e final e segue o dia de movimento da loja, com corte à 1h. Datas iguais retornam o relatório daquele dia. Datas inexistentes, intervalo invertido, uma data ausente ou filtros combinados retornam 400. Todas as respostas incluem `from` e `to`; `period` preserva dia/mês nas consultas existentes e usa `AAAA-MM-DD..AAAA-MM-DD` para intervalos distintos. A rota de compatibilidade `/report` aceita os mesmos filtros.

Datas e meses futuros retornam 400. O limite é a data civil atual em `America/Maceio`, informada como `today` em `/state`, mesmo antes do corte do movimento à 1h. A consulta do mês atual termina em hoje; meses anteriores continuam completos. O calendário e a digitação respeitam o mesmo limite.

## Erros e idempotência

Alterações de recursos exigem `Idempotency-Key` com 16 a 80 letras, números ou hífens. Repetir a mesma operação com a mesma chave retorna o mesmo resultado. Outra operação usa outra chave.

Sucesso usa HTTP 200. Erros têm formato `{"error":"Mensagem compreensível."}`. Códigos são 400 para validação, 401 para sessão inválida, 403 para permissão, 404 para registro indisponível, 409 para conflito, 413 para corpo acima de 64 KiB, 415 para formato e 429 para excesso de tentativas de login. Consultas sem registros retornam listas vazias.

## Exemplo

1. Consulte `GET /products`.
2. Envie `POST /orders` com `{"customer":"Ana","items":[{"product":1,"price":1500,"qty":2,"notes":"Sem cebola"}]}`.
3. Consulte `GET /orders/12` usando o ID retornado.
4. Envie `POST /orders/12/payments` com `{"balance":3000,"amount":1000,"method":"Pix"}`.
5. Consulte o novo saldo antes da próxima parcela.

Cada alteração usa sua própria chave. Após falha de rede, repita a chave e o corpo originais.

## Compatibilidade

Permanecem disponíveis `GET /state`, `GET /order?id=12`, `GET /report?period=AAAA-MM` e `POST /action`. O último recebe `{key,action,data}` e aplica as mesmas regras. A interface React usa os recursos HTTP documentados acima.

Em produção, interface e API compartilham a origem. No desenvolvimento, o proxy do Vite encaminha `/api` para o servidor local. Credenciais permanecem no servidor.
