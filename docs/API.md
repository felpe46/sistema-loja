# Contrato da API Comanda

Todos os caminhos usam o prefixo `/api`. Corpos são JSON. O cookie `comanda_session` é HttpOnly e SameSite=Strict, com Secure sob HTTPS. Valores monetários são inteiros em centavos. IDs são inteiros estáveis. Datas de eventos são timestamps Unix em milissegundos. Dias de movimento são `AAAA-MM-DD` em `America/Maceio`.

## Sessão

| Método e caminho | Corpo | Resposta | Acesso |
| --- | --- | --- | --- |
| GET /session | — | {user,setup,local,csrf_token?,expires?,idle_expires?} | Público na rede permitida |
| POST /setup | {name,login,password,email} | {user} e cookie | Primeiro acesso, pelo localhost |
| POST /login | {login,password} | {user,csrf_token} e cookie, ou {requires_mfa:true,challenge} | Público na rede permitida |
| POST /login/mfa | {challenge,code} | {user,csrf_token} e cookie | Desafio de login de cinco minutos |
| POST /recovery | {login,email} | {sent:true,email,message,expires} | Solicita link para administrador ativo com email cadastrado |
| POST /recovery/validate | {token} | {expires} | Link de redefinição válido |
| POST /recovery/reset | {token,newPassword,confirmPassword} | {message} e cookie de confirmação do primeiro login administrativo | Link de redefinição válido, consumido na confirmação |
| POST /logout | {} | {} | Autenticado |

Usuário contém `id,name,login,role,must_change_password,mfa_enabled,needs_mfa_setup`. Contas administrativas com confirmação por email também contêm `email,mfa_method`, com `mfa_method=email`. Perfis são `admin` e `staff`. Login tem 2 a 40 letras sem acento, números, pontos, hífens ou sublinhados. O cadastro administrativo exige email válido. O cadastro e a reativação de funcionários usam nome, usuário e senha temporária. Senhas têm de 8 a 128 caracteres. Funcionários recebem senha temporária com validade de uma hora e troca obrigatória e entram com usuário e senha, inclusive contas antigas com autenticador. O administrador precisa configurar MFA antes de acessar os recursos de atendimento. Códigos TOTP já usados são recusados. Códigos de recuperação podem substituí-los uma vez.

Para o administrador, confirmar o código em `/login/mfa` ou ativar o autenticador em `/security/mfa/confirm` emite o cookie HttpOnly `comanda_mfa`, válido por 16 horas para a conta e o navegador. Durante esse prazo, `/login` aceita a senha com os cookies de dispositivo e de confirmação e devolve a sessão diretamente. Os demais logins administrativos com MFA exigem um novo desafio. Funcionários não recebem desafio de código.

Mutações autenticadas exigem `X-CSRF-Token`, obtido em `/session` e nas respostas que emitem/renovam sessão. Atualize-o após troca de senha ou confirmação de identidade. A origem da requisição precisa corresponder à do servidor. HTTPS é obrigatório para clientes fora do loopback.

## Segurança da conta

| Método e caminho | Corpo | Resposta | Acesso |
| --- | --- | --- | --- |
| GET /security/account | — | {user,recovery_remaining,session_id,expires,idle_expires,idle_minutes,lifetime_hours} | Autenticado, inclusive restrito |
| POST /security/password | {currentPassword,newPassword} | {user,csrf_token} e cookie renovado | Própria conta; administrador MFA exige confirmação recente |
| POST /security/reauth | {password,code?} | {user,csrf_token} e cookie renovado | Própria conta; código obrigatório somente para administrador com MFA |
| POST /security/activity | {} | {expires,idle_expires} | Autenticado; enviar somente por interação real |
| POST /security/mfa/enrollment | {} | {enrollment,secret,uri,expires} | Administrador com senha pessoal e confirmação recente |
| POST /security/mfa/confirm | {enrollment,code} | {user,csrf_token,recovery_codes} e cookie | Administrador com confirmação recente |
| POST /security/recovery-codes | {} | {recovery_codes} somente nesta resposta | Administrador com confirmação recente |
| GET /security/sessions | — | Sessões próprias; administrador vê todas | Conta liberada |
| POST /security/sessions/:id/revoke | {} | {current} | Própria sessão ou administrador com confirmação recente para outra pessoa |
| POST /security/sessions/revoke-others | {} | {} | Própria conta com confirmação recente |
| POST /staff/:id/password | {password} | {user,expires} | Administrador com confirmação recente |
| GET /security/audit?before=ID | — | Até 50 eventos anteriores ao ID | Administrador; `before` opcional |

Sessões listadas contêm `id,user_id,name,created,last_activity,expires,idle_expires,ip,user_agent,current`; nenhum token secreto. A revogação do próprio acesso também limpa o cookie. As consultas GET não renovam a inatividade. Limites padrão: administrador 15 minutos, funcionário 30 minutos, duração absoluta 12 horas. A confirmação recente vale cinco minutos e é exigida também em remoção de funcionários, estornos e fechamento do movimento, inclusive por `/action`. O administrador autenticado cadastra e reativa funcionários sem nova confirmação de identidade.

Contas restritas recebem 403 com `code: PASSWORD_CHANGE_REQUIRED` ou `MFA_SETUP_REQUIRED`. Operações sensíveis sem confirmação recebem 403 `REAUTH_REQUIRED`; confirme a identidade e repita a operação. Excesso de tentativas recebe 429 `LOGIN_THROTTLED`, persistido entre reinícios. A recuperação administrativa invalida sessões, códigos anteriores e a configuração MFA, exigindo um novo autenticador. Detalhes em [SECURITY.md](SECURITY.md).

## Produtos e funcionários

| Método e caminho | Corpo | Resposta | Acesso |
| --- | --- | --- | --- |
| GET /products | — | Produtos ativos | Autenticado |
| GET /products/:id | — | Produto | Administrador |
| POST /products | {name,category,price} | {} | Administrador |
| PATCH /products/:id | {name,category,price} | {} | Administrador |
| DELETE /products/:id | {} | {} | Administrador |
| GET /staff | — | Contas sem senhas | Administrador |
| GET /staff?status=inactive | — | Contas removidas sem senhas | Administrador |
| POST /staff | {name,login,password,reactivate?} | Usuário criado ou reativado | Administrador |
| DELETE /staff/:id | {} | {} | Administrador |

A remoção de funcionário desativa a conta, revoga todas as sessões e bloqueia novos logins. O histórico de pedidos, recebimentos e alterações mantém a identificação do responsável. A conta administrativa não pode ser removida. O login da conta removida permanece associado à mesma identidade. A repetição com a mesma chave retorna sucesso; uma nova operação contra uma conta já removida retorna conflito.

Para reutilizar o acesso do mesmo funcionário, consulte as contas removidas e envie `POST /staff` com o login anterior, uma nova senha válida e `reactivate:true`. A reativação preserva ID, nome, login e histórico, substitui a senha e revoga sessões anteriores. A resposta acrescenta `reactivated:true`. Cadastro ativo ou administrativo continua retornando 409, mesmo com essa confirmação. Sem `reactivate:true`, um login removido retorna 409 pedindo confirmação. O filtro de funcionários aceita `active` (padrão) e `inactive`.

Produto contém `id,name,category,price`. Nome tem até 80 caracteres, categoria até 50 e preço é positivo. A remoção desativa o cadastro e preserva os itens dos pedidos.

## Pedidos e itens

| Método e caminho | Corpo | Resposta | Acesso |
| --- | --- | --- | --- |
| GET /orders/events | — | Fluxo SSE. Cada mensagem contém apenas a revisão atual, enviada na conexão, após alterações confirmadas e a cada 15 segundos. | Autenticado |
| GET /orders/board?since=… | — | {day,revision,orders,dispatched} ou {unchanged:true} se a revisão opcional continua atual | Autenticado |
| GET /orders | — | Pedidos abertos | Autenticado |
| GET /orders?status=closed | — | Até 50 pedidos quitados ou despachados mais recentes (compatibilidade) | Autenticado |
| GET /orders/history?q=&page=1&pageSize=50 | — | `{items,total,page,pageSize}`; busca no histórico completo por nome ou número; tamanho máximo 100 | Autenticado |
| GET /orders?status=dispatched | — | Pedidos despachados no dia de movimento atual (virada às 1h) | Autenticado |
| GET /orders/:id | — | Detalhes | Abertos e quitados para a equipe. Cancelados para administrador ou participante; excluídos retornam 404 |
| POST /orders | {customer,items:[{product,price,qty,notes}],order_type?,delivery_payment_method?,delivery_change?} | {id,order_number,print_job?} | Autenticado |
| GET /orders/print-pending | — | {configured,orders:[{id,customer,order_number,pending}]} com até 30 pedidos recentes com pendências | Autenticado |
| GET /orders/:id/print-jobs | — | {configured,jobs:[{id,kind,created,status,error}]} | Equipe com acesso ao pedido do Salão |
| POST /orders/:id/print-jobs/:job/reprint | {} | {id,print_job} | Equipe com acesso ao pedido do Salão |
| POST /print-agent/heartbeat | {} | {connected:true} | Token exclusivo do agente no cabeçalho `Authorization: Bearer ...` |
| POST /print-agent/claim | {} | {job:null} ou {job:{id,lease,kind,payload}} | Token exclusivo do agente |
| POST /print-agent/result | {id,lease,status,error?} | {accepted:true} | Token exclusivo do agente; reserva vencida retorna 409 |
| GET /orders/:id/dispatch | — | {message,whatsapp_url} para confirmação | Autenticado |
| POST /orders/:id/dispatch | {version} | {id,order_number,status,message,whatsapp_url} | Autenticado; `message` de versões antigas recebe 409 |
| GET /delivery-settings | — | {dispatch_message} | Administrador |
| PATCH /delivery-settings | {dispatch_message} | {dispatch_message} | Administrador |
| GET /delivery-locations | — | {neighborhoods,streets} | Autenticado |
| GET /delivery-customer?phone=NUMERO | — | {customer} ou {customer:null} | Autenticado |
| POST /delivery-neighborhoods | {name,delivery_fee} | {id} | Administrador |
| PATCH /delivery-neighborhoods/:id | {name,delivery_fee} | {id} | Administrador |
| DELETE /delivery-neighborhoods/:id | {} | {} | Administrador |
| POST /delivery-streets | {neighborhood_id,name} | {id} | Administrador |
| PATCH /delivery-streets/:id | {neighborhood_id,name} | {id} | Administrador |
| DELETE /delivery-streets/:id | {} | {} | Administrador |
| PATCH /orders/:id | {version,customer} | {id,status} | Administrador |
| PATCH /orders/:id/change | {version,delivery_change} | {id,status} | Autenticado; delivery em dinheiro ainda aberto |
| DELETE /orders/:id | {version,reason} | {id,status} | Administrador |
| POST /orders/:id/items | {items:[{product,price,qty,notes}],opened?} | {id,status,print_job?} | Funcionário em pedido aberto ou Salão quitado. Administrador também em quitado |
| PATCH /orders/:id/items/:line | {version,qty,notes,reason?} | {id,status} | Funcionário em pedido aberto. Administrador também em quitado |
| DELETE /orders/:id/items/:line | {version,qty,reason?} | {id,status} | Mesmas permissões da edição |

Pedido contém `id,customer,order_type,creator,creator_name,opened,status,finished,finish_day,version,total,paid,balance,delivery_payment_method,delivery_change`. Detalhes acrescentam `lines,payments,changes`. Linhas contêm `id,order_id,product,name,price,qty,notes`. Status persistidos são `open`, `closed` e `cancelled`; a exclusão responde `deleted` e remove o registro.

Para Salão, envie `order_type: "salao"`, `customer` e `items`. Criação e acréscimos retornam `print_job` e enfileiram a comanda na mesma transação do pedido. Em acréscimos, envie o `opened` que consta no detalhe para validar a identidade da comanda. Um acréscimo em pedido quitado preserva os recebimentos e reabre o saldo. Os estados de impressão são `queued`, `sending`, `sent`, `failed` e `uncertain`. O estado `sent` indica envio ao Windows.

O agente usa uma credencial hexadecimal de 32 bytes em `COMANDA_PRINT_AGENT_TOKEN`, separada de sessões de funcionários. As três rotas do agente aceitam somente POST JSON sobre HTTPS público ou loopback, não usam cookie nem CSRF e não permitem consultar outros dados da loja. O servidor entrega uma única comanda reservada por vez; o agente confirma `sent`, `retry`, `failed` ou `uncertain` com o mesmo `lease`. A confirmação repetida ou vencida retorna 409. Quando o agente não envia sinais por 60 segundos, `configured` volta a `false`. Veja [PRINT-AGENT.md](PRINT-AGENT.md).

Pedidos para retirada usam `order_type: "local"` ou omitem o tipo. Para delivery, envie `order_type: "delivery"`, `delivery_phone`, `neighborhood_id`, `delivery_address`, `delivery_number` e `delivery_payment_method` (`Dinheiro`, `Pix` ou `Cartão`); `delivery_complement` é opcional. O servidor recusa delivery sem forma de pagamento válida. A escolha representa a forma combinada para pagar e aparece na comanda; ela não registra recebimento no caixa. Pedidos antigos sem escolha continuam acessíveis e mostram “Não informado” na comanda. O servidor salva o nome do bairro e o endereço informado no pedido, preservando-os após alterações no cadastro. Também aceita `street_id` de uma rua cadastrada no bairro quando `delivery_address` não é informado.

`delivery_change` é o valor do troco em centavos, opcional e aceito somente com `delivery_payment_method: "Dinheiro"`. Quando omitido, vale zero. O valor informado aparece logo abaixo do total na comanda e não registra um pagamento no caixa.
O troco de um delivery em dinheiro ainda aberto pode ser alterado no detalhe do pedido. Envie a versão atual para impedir que alterações simultâneas sejam sobrescritas.

A taxa `delivery_fee` é um valor inteiro em centavos, igual a zero para entrega grátis. Ao abrir um pedido delivery, o servidor registra a taxa atual do bairro no pedido e a inclui no total. O saldo do delivery é sempre zero, pois ele é finalizado pelo despacho. Se o cliente enviar `delivery_fee`, o servidor rejeita o pedido com 409 quando ela divergir da taxa atual. Alterações posteriores no bairro não mudam a taxa dos pedidos existentes. Cadastros e pedidos anteriores recebem taxa zero.

O delivery identifica o cadastro pelo telefone com DDD, normalizado para 10 ou 11 dígitos. A consulta retorna o nome e o endereço do último pedido desse telefone para facilitar uma nova entrega. Um novo pedido atualiza esse cadastro após a gravação completa. O aviso de pedidos abertos com o mesmo nome aparece somente para pedidos de retirada.

Funcionários consultam os pedidos quitados ou despachados pela tela **Pedidos Finalizados**, inclusive os atendidos por outros membros da equipe. Na aba **Delivery** da tela de pedidos, os pedidos em preparo aparecem em **Pedidos feitos** e os despachados no dia de movimento atual em uma seção separada logo abaixo. Às 1h, a seção começa vazia; os pedidos anteriores continuam em **Pedidos Finalizados** e nos relatórios. A listagem de **Pedidos Finalizados** não contém pedidos abertos, cancelados ou excluídos. As consultas de detalhes não liberam edição de pedidos quitados, estornos, exclusão nem relatórios para funcionários. O filtro `status` aceita `open`, `closed` e `dispatched`; outros valores retornam 400.

Relatórios aceitam intervalos de até 366 dias e recusam períodos com mais de 5.000 pedidos ou recebimentos relevantes. Reduza o intervalo quando o limite for atingido; os totais retornados nunca são truncados.

Nome do cliente tem até 80 caracteres e observação até 500. Quantidade de inclusão é de 1 a 999, com no máximo 200 itens por requisição. O preço informado deve coincidir com o cadastro ativo. Itens existentes conservam o preço histórico. Observações diferentes geram linhas distintas.

Edição e exclusão enviam a versão obtida na última consulta. Redução após recebimento exige motivo. Se o novo total ficar abaixo do recebido, é necessário estornar o excedente primeiro. A exclusão é permitida ao administrador autenticado, sem exigir nova confirmação de identidade. Ela exige motivo e versão atual e remove permanentemente pedido, itens, pagamentos e alterações. A consulta posterior retorna 404. O ID interno excluído fica disponível para reutilização; o número exibido pertence ao dia de movimento e reinicia em 1 na virada das 1h. Os totais de relatórios anteriores são recalculados sem os pagamentos excluídos. A auditoria de segurança registra a ação, sem guardar os dados do pedido.

O despacho exige delivery aberto com itens, total positivo e `version` atual. A operação é transacional e idempotente, fecha o pedido, grava `dispatched_at`, `dispatch_message` e o histórico. A interface não abre o WhatsApp, não mostra link de mensagem e não envia mensagem ao cliente. Uma aba antiga que enviar `message` recebe 409 com orientação para atualizar a página; a operação não despacha o pedido. Pedidos despachados ficam somente para consulta. O link ainda existe na resposta da API por compatibilidade, mas não aparece no detalhe do pedido.

A configuração anterior da mensagem de despacho fica preservada no SQLite enquanto a opção do WhatsApp está oculta. Ela aceita `{cliente}`, `{pedido}`, `{valor}` e `{endereco}`. O despacho não cria pagamentos nem receita no caixa. Pagamentos antigos continuam disponíveis no histórico e nos relatórios. Novos pagamentos de delivery são recusados.

## Recebimentos e fechamento

| Método e caminho | Corpo ou parâmetro | Resposta | Acesso |
| --- | --- | --- | --- |
| POST /orders/:id/payments | {balance,amount,method} | {id,status} | Funcionário em aberto |
| POST /orders/:id/payments/:payment/refund | {amount,reason} | {id,status} | Administrador |
| GET /reports?period=AAAA-MM-DD | Dia | {period,days,orders,payments} | Administrador |
| GET /reports?period=AAAA-MM | Mês | Mesmo formato | Administrador |
| GET /reports?from=AAAA-MM-DD&to=AAAA-MM-DD | Intervalo inclusivo | {period,from,to,days,sales,orders,payments} | Administrador |
| POST /days/close | {day,last} | {} | Administrador |

Formas são `Dinheiro`, `Pix` e `Cartão`. Parcela é positiva e cabe no saldo atual enviado como `balance`. Cada pagamento registra quem recebeu. `last` é o maior ID de pagamento ou estorno do movimento, ou zero quando vazio. Um recebimento após a conferência faz o fechamento falhar com conflito.

`days` contém `day,closed,mode,operator,total,cash,pix,card`. Parcelas e estornos contam no movimento da operação. Pedidos finalizados usam `finish_day`. Fechamento automático ocorre à 1h. Pedidos com saldo seguem abertos.

`sales` contém `total,cash,pix,card,unclassified,days`. O total vendido soma os pedidos finalizados pelo dia de quitação ou despacho, incluindo a taxa de entrega. Os valores do balcão são distribuídos conforme os pagamentos líquidos registrados para cada pedido, mesmo quando ocorreram em outro dia. No delivery, pagamentos líquidos já registrados são considerados primeiro; o restante é atribuído à forma combinada no pedido. Formas ausentes em pedidos antigos aparecem em `unclassified`. Despachar não cria pagamento: `sales` representa vendas, enquanto `days` e `payments` continuam representando recebimentos e estornos efetivamente lançados no movimento. Os totais de fechamento do caixa usam `days`.

Relatórios aceitam um período (`period`) ou as duas datas (`from` e `to`). O intervalo inclui os dias inicial e final e segue o dia de movimento da loja, com corte à 1h. Datas iguais retornam o relatório daquele dia. Datas inexistentes, intervalo invertido, uma data ausente ou filtros combinados retornam 400. Todas as respostas incluem `from` e `to`; `period` preserva dia/mês nas consultas existentes e usa `AAAA-MM-DD..AAAA-MM-DD` para intervalos distintos. A rota de compatibilidade `/report` aceita os mesmos filtros.

Datas e meses futuros retornam 400. O limite é a data civil atual em `America/Maceio`, informada como `today` em `/state`, mesmo antes do corte do movimento à 1h. A consulta do mês atual termina em hoje; meses anteriores continuam completos. O calendário e a digitação respeitam o mesmo limite.

## Erros e idempotência

Alterações de recursos, incluindo redefinição de senha de funcionário, exigem `Idempotency-Key` com 16 a 80 letras, números ou hífens. Repetir a mesma operação com a mesma chave retorna o mesmo resultado. Outra operação usa outra chave.

Sucesso usa HTTP 200. Erros têm formato `{"error":"Mensagem compreensível.","code":"CODIGO_OPCIONAL"}`. Códigos são 400 para validação, 401 para sessão inválida, 403 para permissão, 404 para registro indisponível, 409 para conflito, 413 para corpo acima de 64 KiB, 415 para formato e 429 para excesso de tentativas, 426 para acesso remoto sem HTTPS e 503 para sobrecarga de verificação de senhas. Consultas sem registros retornam listas vazias.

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

## Confirmação por email

Quando a conta administrativa tem email, `POST /api/login` envia um código de seis dígitos e responde com `requires_mfa,challenge,mfa_method=email,expires`. A confirmação usa `POST /api/login/mfa` com `challenge,code`. O código vale por cinco minutos, tem uso único, aceita até cinco tentativas e fica vinculado ao navegador, endereço cadastrado e versão da senha. Cada conta pode solicitar um email a cada cinco minutos, considerando login e confirmação de operações. O intervalo fica no banco e continua valendo após atualizar a página, trocar de navegador, consumir o código ou reiniciar a aplicação.

Para operações sensíveis, `POST /api/security/email/code` recebe `password` com sessão e CSRF válidos e retorna `challenge,expires`. Depois, `POST /api/security/reauth` recebe `password,challenge,code`. Esse código também está vinculado à sessão. Falhas no envio retornam 503 e eliminam o desafio incompleto. O intervalo de cinco minutos continua valendo após falhas, inclusive quando o serviço pode ter aceitado a mensagem antes de interromper a conexão.

## Recuperação por email

A tela de login oferece **Recuperar conta** para o administrador. Solicitações de recuperação por email para funcionários retornam 403 e orientam procurar o administrador para redefinir o acesso em Equipe. A solicitação verifica a existência do usuário, se a conta está ativa e se o email corresponde ao cadastro. Usuário inexistente retorna 404. Conta inativa retorna 403. Email ausente ou divergente retorna 400. Uma solicitação durante o intervalo entre envios retorna 429. Cada conta compartilha o intervalo persistente de cinco minutos entre recuperação, login e confirmação de operações.

O email contém um link para `/redefinir-senha#token=TOKEN`. A tela valida o token com a API antes de exibir **Nova senha**, **Confirmar senha** e **Confirmar redefinição**. O token é aleatório, guardado como hash e vinculado à conta, email e versão da senha. Ele expira em cinco minutos e tem uso único. Visitar o link mantém sua validade até a confirmação.

A redefinição mantém o segundo fator da conta administrativa, encerra todas as sessões, invalida as confirmações de navegador e os demais desafios da conta, e libera a senha temporária vencida. Funcionários recuperam o acesso por senha temporária emitida pelo administrador em **Equipe → Redefinir acesso**. Cadastro e reativação de funcionários dispensam email. O endpoint de edição de email de funcionário foi removido.

A recuperação retorna `sent:true` somente depois de o serviço SMTP aceitar o envio. A interface abre um popup de confirmação com o endereço destinatário. Falhas de envio retornam 503, removem o desafio incompleto e orientam uma nova tentativa após cinco minutos. O intervalo continua registrado no banco para evitar emails duplicados quando a conexão se interrompe após o provedor aceitar a mensagem.

Após a redefinição, o administrador recebe o cookie HttpOnly `comanda_reset_login`, limitado a `/api/login`, com SameSite=Strict e Secure sob HTTPS. Ele identifica uma confirmação de uso único, guardada como hash no banco e vinculada à conta, email, versão da senha e dispositivo. O prazo máximo é de 16 horas, conforme a política de confirmação de navegador. O primeiro login exige a nova senha e consome a confirmação no servidor, entrando diretamente. A resposta limpa o cookie e mantém o token de confirmação fora do JSON.

O intervalo entre emails permanece ativo. Novos logins seguem a confirmação habitual. A regra passa a valer para redefinições feitas a partir desta atualização. A confirmação recente de operações sensíveis considera os cinco minutos desde a redefinição.
