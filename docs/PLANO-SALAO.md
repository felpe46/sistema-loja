# Plano de implementação — modalidade Salão

Status: modalidade, interface móvel e fila de impressão implementadas no projeto. A homologação física depende da instalação da fila da térmica no Windows e de testes nos aparelhos da equipe. A configuração está no [README](../README.md#ativar-a-impressão-automática-do-salão-no-windows).

## Objetivo

Adicionar Salão como terceira modalidade, ao lado de Delivery e Retirada. O funcionário seleciona os produtos e informa somente o nome do cliente como dado de identificação. O fluxo deve priorizar o atendimento pelo navegador do celular.

Nome obrigatório, após remover espaços nas extremidades, com o limite atual de 80 caracteres. Pelo menos um item válido é obrigatório. Telefone, endereço, bairro e mesa não são necessários. Observações dos itens continuam opcionais. Clientes com o mesmo nome podem ter pedidos separados, identificados pelo número do pedido.

## Regra de atendimento definida

O usuário esclareceu que finalizar registra o pedido, mas permite adicionar mais itens, imprimir uma nova comanda e pagar a qualquer momento. Portanto, confirmação do pedido e quitação são eventos diferentes. Não se deve marcar um pedido como pago ao confirmar seu cadastro.

| Evento | Comportamento |
| --- | --- |
| Confirmar pedido | Salvar nome e itens, atribuir número e enfileirar automaticamente a comanda na impressora da loja. Não exigir pagamento. |
| Acrescentar itens | Manter número, cliente, itens anteriores e recebimentos; recalcular total e saldo e enfileirar automaticamente uma nova comanda. |
| Receber pagamento | Permitir recebimento a qualquer momento após a confirmação, integral ou parcial, pelas formas já existentes. |
| Quitar o saldo | Identificar o pedido como Pago e disponibilizá-lo no histórico financeiro. |

Na interface, usar “Pedido confirmado” para o resultado do cadastro e “A pagar”, “Parcialmente pago” ou “Pago” para a situação financeira. Um pedido confirmado com saldo continua acessível na aba Salão para acréscimos e recebimentos. O pagamento mantém o registro do funcionário que recebeu e do dia de movimento.

Como regra proposta para pagamento antes do fim do consumo, permitir acrescentar itens também a um Salão já quitado: preservar os recebimentos e reabrir somente o saldo adicional. Exemplo: total de R$ 40 pago, acréscimo de R$ 12, novo total de R$ 52, recebido de R$ 40 e saldo de R$ 12. Essa extensão requer permitir a operação de acréscimo para funcionários em Salão quitado; não libera outras alterações administrativas.

Hoje a venda é atribuída ao dia da quitação. Reabrir um pedido quitado pode mudar sua presença no relatório de vendas até a nova quitação; os recebimentos continuam nos dias originais. O plano propõe preservar essa regra e testar explicitamente acréscimos após quitação, inclusive entre dias de movimento, antes da liberação.

## Comanda após acréscimos

Gerar uma nova comanda após cada confirmação de acréscimos, mantendo o número do pedido. Proposta de conteúdo: lista completa atualizada, identificação “COMANDA ATUALIZADA”, data/hora, total, valor recebido e saldo. Destacar os acréscimos dessa operação para evitar que itens anteriores sejam preparados novamente; preservar os dados dessa operação mesmo quando produtos iguais forem agrupados na lista total.

Se a impressão falhar, o pedido e os acréscimos já salvos permanecem registrados. A ação Reimprimir deve repetir a impressão, sem reenviar itens. Não deduzir que houve impressão física apenas porque o Windows aceitou o trabalho.

Destino definido pelo usuário: a única impressora térmica conectada ao sistema da loja, automaticamente, inclusive para pedidos feitos nos celulares dos funcionários. O celular não precisa abrir uma janela de impressão nem instalar driver. A Epson e impressoras virtuais não são destinos alternativos.

## Impressão automática centralizada

Fluxo: celular → API da loja → pedido e trabalho de impressão salvos no SQLite → processador local da fila → spooler do Windows → impressora configurada.

A criação e cada confirmação de acréscimos no Salão geram um trabalho de impressão. Uma alteração de pagamento, por si só, não dispara outra comanda de produção; comprovantes de pagamento podem continuar como ação específica. A impressão automática deste plano aplica-se ao Salão.

### Registro confiável da fila

- Criar tabela `print_jobs` por migração, com identificador próprio, identidade estável do pedido/operação, sequência da comanda, tipo inicial/atualização/reimpressão, destino, estado, tentativas, horários, erro e identificador do trabalho no Windows quando disponível.
- Salvar pedido ou acréscimos e seu trabalho de impressão na mesma transação, junto à resposta idempotente já existente. Se a gravação da fila falhar, a operação inteira é desfeita. Se a impressão falhar depois do commit, a venda permanece salva e o trabalho fica para tratamento.
- Guardar uma cópia imutável do conteúdo da comanda e dos acréscimos da operação. O processador não deve consultar os itens atuais e imprimir um conteúdo diferente do confirmado quando a fila atrasar.
- Aplicar unicidade por operação e tipo de impressão automática, respeitando que as chaves de requisição atuais são por usuário. Duplo toque, repetição de requisição ou reconexão não criam um segundo trabalho automático para a mesma operação.
- Preservar sequência por pedido, impedir dois processadores de assumirem o mesmo trabalho e usar uma reserva recuperável após reinício. Processar fora da transação e da requisição HTTP, sem bloquear outros atendimentos enquanto a impressora responde.
- Não identificar trabalhos somente pelo ID numérico atual do pedido: o sistema permite excluir pedidos e reutilizar IDs. Usar identidade de operação independente, definir tratamento de trabalhos pendentes na exclusão e impedir associação com um pedido novo que reutilize o número interno.

### Execução no Windows

Um componente local de impressão, supervisionado para iniciar com o Windows, consumirá a fila persistente. Na instalação, identificar a única impressora térmica conectada, validar seu driver e capacidade de impressão e registrar sua fila explicitamente na configuração. A execução deve funcionar com o navegador fechado e sem sessão de funcionário aberta no computador.

A descoberta deve considerar dispositivo, porta, driver e capacidade confirmada; não basta usar a primeira fila, procurar a palavra “térmica” no nome ou assumir que a impressora padrão é a correta. Filas duplicadas do mesmo equipamento não representam duas impressoras físicas. Havendo um único equipamento térmico validado, vinculá-lo à integração. Sem candidato validado ou com mais de um equipamento possível, manter os trabalhos pendentes e informar que a configuração precisa de revisão, sem escolher outro destino.

Depois de configurada, manter a vinculação ao equipamento térmico. Se desconectado, desligado ou temporariamente indisponível, preservar a fila; não redirecionar para Epson, PDF ou outra impressora. Uma troca de equipamento exige revalidar a vinculação.

O instalador atual configura a aplicação como tarefa de inicialização sob a conta `SYSTEM`. Validar o acesso à impressora na identidade do componente de impressão, sem presumir que a impressora visível ao usuário também esteja acessível ao processo de serviço. Não usar “impressora padrão” como destino implícito: no Windows ela é consultada por usuário, conforme a [API do spooler](https://learn.microsoft.com/en-us/windows/desktop/printdocs/printing-and-print-spooler-functions).

Definir o adaptador após confirmar o modelo real. Para impressora térmica compatível, avaliar linguagem nativa e codificação de acentos; para impressão via driver, gerar documento/layout compatível e enviá-lo por mecanismo sem diálogo. Não enviar PDF diretamente como dados RAW a uma impressora que não entenda PDF: o conteúdo RAW precisa estar na linguagem aceita pelo equipamento, conforme [WritePrinter](https://learn.microsoft.com/en-us/windows/win32/printdocs/writeprinter).

Usar comunicação local com destino pré-configurado; requisições dos celulares solicitam operações de pedido ou reimpressão, sem fornecer comandos de sistema, arquivos arbitrários ou nomes livres de impressora. Em desenvolvimento e testes, usar adaptador simulado; habilitar a impressora física apenas na configuração da loja.

### Falhas e acompanhamento

Estados propostos: Na fila, Enviando, Enviada à impressora, Falha e Resultado incerto. Mostrar o estado no pedido e disponibilizar à equipe uma lista de pendências. Não apresentar “Impressa” como certeza física quando o driver só informa que recebeu o trabalho.

Tentar novamente automaticamente, com intervalo e limite, quando houver certeza de falha antes de o spooler aceitar o trabalho. Se o Windows já aceitou, acompanhar o mesmo trabalho, inclusive sem papel ou offline, em vez de criar outro. Em queda de processo durante o envio, conciliar o identificador da operação com o spooler; quando não for possível determinar o resultado, marcar como incerto e pedir conferência/reimpressão explícita, evitando repetição automática que possa duplicar uma comanda já produzida.

Reimpressões geram um novo trabalho vinculado ao original, identificado como REIMPRESSÃO, com autoria e horário. A ação não altera itens ou pagamentos. Um pedido com falha de impressão continua confirmado; a tela mostra a pendência e permite prosseguir no atendimento.

A fila sobrevive a reinícios. Trabalhos ainda não enviados voltam ao processamento quando o componente e a impressora estiverem disponíveis; trabalhos com resultado incerto seguem a conciliação acima. O computador precisa permanecer ligado e conectado para receber pedidos no servidor atual e executar as impressões.

### Verificação local e identificação do equipamento

Na consulta somente de leitura realizada durante o planejamento, o spooler estava em execução com inicialização automática. Foram encontradas as filas `EPSON L1250 Series (Copiar 1)` na porta `USB001`, `EPSON L1250 Series`, `EPSON401865 (L1250 Series)` e `Microsoft Print to PDF`. A fila WSD `EPSON401865 (L1250 Series)` estava offline; as demais eram reportadas como normais. Esse estado não comprova impressão física nem disponibilidade para a conta de serviço.

A documentação menciona uma antiga AppTech-Q851L, ausente nessa consulta. O usuário definiu que será usada a única térmica conectada ao sistema, sem indicar modelo. Portanto, o destino funcional está definido; identificar a fila dessa térmica, seu driver e formato de papel é uma tarefa técnica da instalação. A consulta atual não identificou essa fila, e não autoriza presumir que a Epson seja o equipamento correto. Nenhuma impressão de teste, instalação de driver ou mudança na configuração do Windows foi executada nesta etapa.

## Fluxo proposto para o funcionário

1. Abrir a aba Salão e tocar em Novo pedido. A modalidade já vem selecionada.
2. Buscar produtos por nome ou categoria, informar quantidade e observação quando necessário.
3. Consultar o resumo, editar ou remover itens e continuar.
4. Informar o nome e revisar itens e total, sem preencher dados de entrega.
5. Tocar em Confirmar pedido. Exibir sucesso somente após confirmação do servidor, com número e nome.
6. Mostrar que a comanda entrou na fila automática da loja e oferecer Ver pedido e Novo pedido do Salão.
7. No detalhe, permitir Adicionar itens e Receber pagamento. Após salvar acréscimos, enviar automaticamente a nova comanda à fila, sem exigir novamente o nome do cliente.

Usar “Confirmar pedido” para o cadastro e separar esse resultado da situação financeira. Os links de retorno devem manter a modalidade Salão. O número do pedido e a modalidade aparecem no cartão, detalhe, histórico e comanda.

Pedidos com nomes semelhantes podem ser apresentados para consulta, sem impedir um novo cadastro nem juntar comandas automaticamente.

## O que existe e o que precisa mudar

| Área | Situação encontrada | Trabalho previsto |
| --- | --- | --- |
| Tipos de pedido | `local` representa Retirada; existe também `delivery`. | Acrescentar `salao`, centralizar o tipo e os rótulos e preservar o significado dos registros antigos. |
| Banco | `orders.order_type` é texto, sem restrição SQL às duas modalidades; não existe fila central de impressão. | Reutilizar a coluna de modalidade e criar a tabela persistente `print_jobs` por migração, preservando os pedidos antigos. |
| API | A criação aceita apenas `local` e `delivery`. | Aceitar `salao`, validar nome e itens no servidor e manter dados e taxa de entrega vazios/zerados. Tipos desconhecidos continuam inválidos. |
| Lista de pedidos | Tudo que não é delivery cai em Retirada; contagem e teclado das abas pressupõem duas opções. | Filtrar cada modalidade explicitamente, acrescentar contagem própria e adaptar navegação das três abas. |
| Editor | Já existe cadastro com itens e nome para Retirada. | Reaproveitar componentes; adaptar seleção, navegação, revisão e mensagens. Buscar bairros somente quando houver necessidade de delivery. |
| Detalhe e pagamentos | Links de retorno e regras distinguem delivery dos demais; funcionários não acrescentam itens em pedidos quitados. | Identificar Salão, permitir recebimentos a qualquer momento e implementar a regra proposta de acréscimo após quitação com saldo reaberto. |
| Histórico | A consulta resumida não retorna `order_type`. | Incluir a modalidade no contrato e na exibição dos pedidos finalizados. |
| Relatórios | Agrupam pedidos não delivery como atendimento local/Balcão; vendas seguem o dia da quitação. | Separar Salão e Retirada e conferir pagamentos parciais, reabertura após quitação e eventual mudança de dia da venda sem duplicar recebimentos. |
| Impressão | A comanda atual usa a impressão do navegador; o fluxo de adicionar itens volta ao detalhe. | Enfileirar automaticamente a comanda inicial e cada atualização; integrar o processador Windows, acompanhamento de falhas e reimpressão sem reenviar itens. |
| Sincronização | Eventos do servidor, reconexão e consultas periódicas de contingência já existem. | Reutilizar e verificar atualização entre celulares, retorno ao aplicativo e perda de rede. |
| Reenvio | Chaves de idempotência pendentes ficam na memória da página. | Preservar a identidade da tentativa ao recuperar um rascunho com envio incerto, evitando duplicação após recarregar. |

Arquivos centrais: `src/domain/models.ts`, `src/features/orders/OrdersPage.tsx`, `OrderEditor.tsx`, `OrderDetailPage.tsx`, `CompletedOrdersPage.tsx`, `OrderPrintDialog.tsx`, `src/services/shop.ts`, `src/services/http.ts`, `src/features/reports/ReportsPage.tsx`, `backend/application/orders.mjs`, `backend/application/store.mjs`, `backend/infrastructure/database.mjs`, `backend/infrastructure/repositories.mjs`, `src/styles.css` e scripts de instalação/inicialização Windows. Acrescentar módulos próprios para fila, renderização e adaptador de impressão.

## Experiência no celular

- Priorizar uma coluna, leitura clara e ações principais próximas do polegar. No desktop, conservar o aproveitamento de espaço disponível.
- Planejar resumo compacto com quantidade, total e ação principal acessíveis durante a seleção; evitar que a barra encubra os últimos itens ou campos.
- Ajustar as três abas para telas pequenas e contagens grandes, sem cortar títulos nem provocar rolagem horizontal da página.
- Padronizar áreas de toque com meta de pelo menos 44 × 44 pixels CSS, espaçamento entre ações e campos com texto de pelo menos 16 pixels.
- Revisar rolagens internas do cardápio e dos diálogos para evitar disputa com a rolagem da página.
- Manter nome, quantidade, observação e botões alcançáveis com teclado aberto. Testar também mensagens de erro e retorno do foco ao fechar diálogos.
- Respeitar áreas seguras próximas a recortes e à barra de gestos. Adaptar alturas à área visível e à orientação; avaliar VisualViewport apenas onde os testes mostrarem necessidade.
- Permitir zoom e aumento de texto. Verificar rótulos, foco e uso básico com VoiceOver e TalkBack.
- Validar todo o percurso do funcionário: login, menu, lista, criação, detalhe, recebimento quando aplicável e histórico.

Referências técnicas: [áreas seguras com CSS env()](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/env) e [área visual da página e teclado](https://developer.mozilla.org/en-US/docs/Web/API/VisualViewport).

## Continuidade do atendimento

Salvar um rascunho por usuário e tentativa de pedido, com prazo de expiração e descarte após sucesso ou abandono explícito. Não apresentar rascunho de outro funcionário ao trocar a conta.

Preservar nome, modalidade, itens, quantidades e observações ao recuperar o rascunho. Revalidar produtos e preços no servidor antes de confirmar. Diferenciar rascunho não enviado, envio com resultado desconhecido e pedido confirmado; retomar uma tentativa incerta com sua chave original antes de permitir uma nova venda idêntica.

Mostrar estado de envio e erro de rede, impedir toques repetidos durante a operação e manter dados quando houver falha. Um pedido só está registrado quando o servidor confirma. Uma fila completa de vendas offline fica fora desta primeira entrega.

Na volta após bloqueio de tela ou troca de aplicativo, atualizar pedidos e sessão sem apagar o rascunho. Manter controles existentes contra conflitos quando dois funcionários alterarem a mesma comanda.

## Matriz de validação

Cobertura proposta: larguras de 320, 360, 375, 390, 412 e 430 pixels CSS, orientação vertical e horizontal, além do layout desktop. Registrar modelos e versões de sistema/navegador realmente testados; a lista final deve considerar os celulares usados pela equipe.

| Ambiente | Verificações |
| --- | --- |
| Safari em iPhone compacto e em iPhone com área de gestos | Teclado, áreas seguras, foco, rolagem, diálogos e retorno após suspender o navegador. |
| Chrome em Android compacto/intermediário e tela maior | Teclado, navegação Voltar, desempenho, reconexão e ações por toque. |
| Samsung Internet, caso usado pela equipe | Fluxo completo de atendimento e disposição das ações. |
| Emulação automatizada em Chromium e WebKit | Fluxos principais, diferentes dimensões, conteúdo longo e regressões visuais/funcionais. |

Adicionar testes de navegador, por exemplo com [Playwright e emulação de dispositivos](https://playwright.dev/docs/emulation), complementarmente aos testes atuais. Emulação não substitui a validação do teclado, suspensão e impressão em aparelhos reais.

Critérios de aceitação:

1. Criar Salão com nome válido e itens, sem solicitar telefone, endereço ou mesa; rejeitar nome vazio e pedido sem produtos também pela API.
2. Cada modalidade aparece somente em sua aba, com contagem correta e retorno para a aba de origem.
3. Nomes iguais geram comandas independentes; itens e observações permanecem corretos ao editar.
4. Pedido criado aparece nos outros dispositivos conectados, e a lista se recupera após reconexão.
5. Repetir uma tentativa cujo resultado foi perdido não gera outro pedido, inclusive na recuperação do rascunho.
6. Nenhum campo ou botão essencial fica inacessível com teclado aberto; não há rolagem horizontal da página nas dimensões previstas.
7. Modalidade e valores aparecem corretamente no detalhe, histórico, impressão e relatórios; confirmar um pedido não registra pagamento.
8. Delivery e Retirada mantêm seus fluxos atuais; pedidos históricos continuam com sua classificação original.
9. As verificações `npm run lint`, `npm test` e `npm run build` passam, além dos novos testes de navegador e da conferência nos aparelhos.
10. Acrescentar itens mantém número, cliente e pagamentos, atualiza total e saldo e gera nova comanda com os acréscimos identificados.
11. Receber antes ou depois dos acréscimos, inclusive em parcelas, não perde recebimentos nem cobra novamente o que já foi pago.
12. Pela regra proposta, acrescentar R$ 12 a um pedido quitado de R$ 40 resulta em total de R$ 52 e saldo de R$ 12; validar também concorrência entre acréscimo e pagamento e a repercussão nos relatórios entre dias diferentes.
13. Reimprimir não desfaz o pedido e não duplica itens. Falhas permitem reimprimir a comanda correspondente à operação.
14. Confirmar um Salão em iPhone ou Android produz automaticamente a comanda na impressora configurada, sem abrir diálogo no celular; confirmar acréscimos produz uma nova comanda.
15. Reenviar a mesma operação cria somente um trabalho automático. Falhas de gravação não deixam pedido confirmado sem o trabalho correspondente. Validar também dois celulares enviando simultaneamente.
16. Impressora offline, falta de papel, reinício do processador e reinício do computador preservam pedidos e fila; retomada não reenvia cegamente trabalhos já aceitos pelo Windows.
17. A comanda preserva a versão confirmada e os acréscimos correspondentes mesmo se outra alteração ocorrer antes de o trabalho ser processado.
18. Testar impressão física sob a identidade usada pelo componente e após reinício sem login interativo, incluindo acentos, nomes longos, observações, largura e corte quando suportado.
19. Testar resultado incerto e reimpressão explícita; a interface não confunde envio ao spooler com confirmação física. Exclusão de pedido e reutilização de ID não associam um trabalho antigo a um novo pedido.
20. Identificar e vincular a única térmica validada, distinguindo filas duplicadas de equipamentos diferentes. A ausência ou indisponibilidade da térmica mantém trabalhos pendentes e nunca redireciona para Epson, PDF ou outra impressora.

## Sequência de implementação

1. Identificar tecnicamente a única impressora térmica conectada, vincular sua fila, validar formato de papel e acesso pela identidade do componente; detalhar acréscimos após quitação e registrar a matriz inicial de aparelhos/navegadores.
2. Implementar modalidade, validação e contratos; cobrir regras de negócio e compatibilidade com pedidos antigos.
3. Implementar migração da fila, gravação transacional, conteúdo imutável e processador com adaptador simulado; validar retomada, concorrência e reenvios.
4. Integrar o adaptador Windows ao equipamento confirmado e à inicialização automática; verificar a saída física e falhas em ambiente de homologação.
5. Integrar abas, cadastro, detalhe, histórico e relatórios, com estado da impressão e reimpressão explícita.
6. Ajustar o fluxo móvel e a recuperação de rascunho com tratamento de envio incerto.
7. Executar regressões e o percurso completo celular → servidor → impressora em iPhone e Android reais.
8. Preparar uma versão verificável, atualizar documentação operacional e realizar um piloto com a equipe antes da liberação geral.
