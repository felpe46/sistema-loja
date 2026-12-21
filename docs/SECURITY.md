# Segurança das contas e acesso local

O Comanda mantém contas, sessões, contadores de tentativas e auditoria no SQLite deste Windows. Funcionários entram com usuário e senha, sem código adicional. O administrador confirma o acesso com código enviado por email quando há endereço cadastrado, ou pelo aplicativo autenticador TOTP nas contas administrativas antigas sem email. A recuperação de senha por email continua disponível para todas as contas com endereço cadastrado. O atendimento público usa Cloudflare Tunnel, inclusive em redes móveis.

## Primeira entrada após a atualização

A migração encerra as sessões antigas uma vez e exige que os usuários existentes substituam suas senhas. Os cadastros, nomes, produtos, pedidos e pagamentos são preservados. Entre com o usuário e a senha anteriores; a tela **Segurança da conta** libera primeiro a definição da senha pessoal.

Senhas pessoais e temporárias têm de 8 a 128 caracteres; espaços são aceitos. Algumas senhas muito comuns e repetições de um único caractere são recusadas. Não existe obrigação de misturar símbolos, números e maiúsculas. A senha pessoal deve ser diferente da anterior.

O administrador precisa então ativar o autenticador: confirme a senha quando solicitado, leia o QR pelo aplicativo ou digite a chave manual, e informe o código atual de seis dígitos. Depois guarde os dez códigos de recuperação fora do computador da loja. A tela exige confirmar que foram guardados. O segredo e os códigos não ficam disponíveis para consulta posterior.

Até concluir essas etapas, a API e as rotas da interface permitem apenas as funções necessárias de segurança e saída. Uma URL digitada manualmente não libera o atendimento.

## Funcionários e recuperação

Em **Equipe**, o cadastro pede o email do funcionário para recuperação de senha e gera uma senha temporária aleatória de 24 caracteres, com validade de uma hora e troca obrigatória. Depois da troca, o funcionário usa somente usuário e senha para entrar, inclusive se uma conta antiga tiver autenticador configurado. As ações de reativação e redefinição de acesso continuam disponíveis. Para cadastros existentes, o administrador usa **Email de recuperação** para registrar ou corrigir o endereço, com confirmação recente.

Na tela de login, **Recuperar conta** solicita usuário e email. Contas ativas de qualquer perfil recebem um link de uso único para definir **Nova senha** e **Confirmar senha**. O link expira em cinco minutos e o intervalo de envio é compartilhado com os outros emails da conta, persistindo após reiniciar. A recuperação informa quando o usuário não existe, a conta está inativa, o email está ausente ou não corresponde ao cadastro. Solicitações durante o intervalo recebem uma orientação para aguardar cinco minutos. O popup de confirmação aparece após o serviço SMTP aceitar o envio. Falhas orientam uma nova tentativa após esse prazo.

O servidor valida o link antes de exibir o formulário e novamente ao confirmar. O token aleatório de 32 bytes fica no fragmento do link e seu hash é armazenado no banco, vinculado ao email e à versão da senha. Confirmar a redefinição encerra as sessões e invalida os demais links, códigos e confirmações de navegador. A confirmação adicional da conta administrativa continua ativa. Contas inativas permanecem bloqueadas.

Depois de redefinir a senha pelo link, o primeiro login do administrador no mesmo navegador aproveita a confirmação feita por email. É exigida a nova senha. A confirmação do primeiro acesso tem uso único, prazo máximo de 16 horas e fica vinculada à conta, email, versão da senha e dispositivo. Um cookie HttpOnly, SameSite=Strict e Secure sob HTTPS guarda o identificador, cujo hash fica no banco. O login consome a confirmação e apaga o cookie. O prazo de confirmação recente para operações sensíveis continua limitado a cinco minutos desde a redefinição.

## Sessões, atividade e confirmação recente

Em **Segurança da conta**, qualquer pessoa consulta e encerra seus próprios acessos. O administrador vê todos os acessos e pode encerrar os de um funcionário. Cada linha mostra nome, navegador informado pelo aparelho, IP, última atividade e prazo máximo. Esses dados ajudam a reconhecer o aparelho; não são uma identificação física garantida.

Os prazos padrão são:

| Regra | Prazo |
| --- | --- |
| Inatividade administrativa | 15 minutos |
| Inatividade de funcionário | 30 minutos |
| Duração máxima da sessão | 12 horas |
| Confirmação de identidade | 5 minutos |
| Prazo para informar o código solicitado no login | 5 minutos |
| Validade do navegador confirmado para o login | 16 horas |
| Configuração pendente do autenticador | 10 minutos |

Ao confirmar o código da conta administrativa no login ou ativar o autenticador, o sistema lembra a confirmação por 16 horas naquele navegador. Durante esse período, o administrador pode sair e entrar com sua senha. O prazo conta a partir da confirmação do código. Trocar a senha, recuperar a conta ou revogar o acesso do navegador pela tela de segurança invalida essa confirmação.

Interações reais de toque/clique e teclado enviam atividade no máximo uma vez por minuto. Alterações de pedidos também registram atividade. Consultas automáticas de pedidos, dispositivos ou sessão **não** renovam o prazo. O servidor verifica a expiração independentemente do navegador. A duração máxima não é estendida pelas interações nem pela confirmação de identidade.

Cadastrar, reativar e remover contas, redefinir senhas, encerrar acesso alheio, encerrar os próprios outros acessos, gerar códigos, fazer estornos e fechar o movimento exigem confirmação recente. Para o administrador com MFA, trocar a própria senha também exige essa confirmação. A interface pede a senha; somente para o administrador pede também o código por email ou do autenticador. O token da sessão é renovado. Excluir pedidos exige administrador autenticado, motivo e versão atual, sem nova confirmação de identidade. O pedido e seus registros são apagados; a auditoria de segurança mantém o evento da exclusão.

Os prazos podem ser ajustados em `C:\ProgramData\ComandaLoja\comanda-loja.env`, reiniciando a tarefa `ComandaLoja` depois:

```ini
COMANDA_ADMIN_IDLE_MINUTES=15
COMANDA_STAFF_IDLE_MINUTES=30
COMANDA_SESSION_HOURS=12
```

Faixas aceitas: administrador de 2 a 60 minutos; funcionário de 2 a 120 minutos; prazo máximo de 1 a 16 horas. Isso não altera o prazo de cinco minutos da confirmação sensível.

## Domínio público pelo Tunnel

O domínio `pedidos.macburguerdojoaquim.com.br` usa HTTPS na Cloudflare e uma origem HTTP vinculada somente a `127.0.0.1:3180`. O servidor exige o hostname, `X-Forwarded-Proto: https` e um IP único em `CF-Connecting-IP` nas requisições públicas. Usa esse IP para auditoria e limites de tentativas. Ignora `X-Forwarded-For`, que pode conter valores fornecidos pelo visitante. Cookies públicos recebem `Secure`, e origem, CSRF, login e permissões continuam validados. Consulte [DOMAIN.md](DOMAIN.md).

## HTTPS local legado no Linux (não usado nesta publicação)

O projeto oferece uma autoridade certificadora local. Ela precisa ser instalada como confiável em cada aparelho usado na loja; não é automaticamente reconhecida por celulares novos.

No Linux:

```sh
npm run build
node scripts/configurar-https.mjs
```

O script cria `~/.config/comanda-loja/tls`, protegido para o usuário Linux, e atualiza as variáveis HTTPS em `~/.config/comanda-loja.env`, preservando as outras opções. Tanto o serviço quanto `npm start` leem esse arquivo; variáveis já fornecidas ao processo têm precedência. Usa OpenSSL já disponível no Ubuntu. Para o Linux confiar no certificado, execute no terminal:

```sh
sudo install -m 644 "$HOME/.config/comanda-loja/tls/comanda-ca.crt" /usr/local/share/ca-certificates/comanda-loja.crt
sudo update-ca-certificates
systemctl --user restart comanda-loja.service
```

Se o navegador mantiver um armazenamento próprio de certificados, importe ali o mesmo certificado público como autoridade confiável. Abra `https://localhost:3180` no Linux e `https://IP-DO-LINUX:3180` nos celulares da mesma rede.

Para instalar nos celulares, abra `http://IP-DO-LINUX:3183` e baixe o **certificado público**. Essa porta disponibiliza somente a página de instruções e o certificado; não oferece login nem acesso aos dados. Compare a impressão digital SHA-256 exibida no dispositivo com a fornecida pelo script no Linux antes de confiar na autoridade, ou transfira o certificado diretamente a partir do Linux por um meio confiável.

No Android, a opção costuma ficar em **Segurança → Mais configurações de segurança → Criptografia e credenciais → Instalar certificado → Certificado de CA**; o nome varia por fabricante. No iPhone, instale o perfil do certificado em Ajustes e depois ative a confiança total na autoridade em **Geral → Sobre → Ajustes de Confiança de Certificado**. Referências oficiais: [Android/Pixel](https://support.google.com/pixelphone/answer/2844832?hl=pt-BR) e [iPhone](https://support.apple.com/pt-br/102390). Reinicie o navegador se necessário. Não prossiga ignorando um aviso de certificado: conclua a instalação da autoridade.

Distribua somente `comanda-ca.crt`. Nunca distribua `ca.key`, `server.key` ou `security.key`.

O certificado do servidor vale por 90 dias e é renovado quando faltam menos de 30 dias ou quando aparecem outros IPs locais. A verificação ocorre no início e a cada 15 segundos. Se o Linux mudar de rede, mantenha os celulares na mesma rede e use o novo IP; a autoridade continua a mesma, sem reinstalação nos aparelhos que já confiam nela. Um nome `NOME-DO-LINUX.local` pode facilitar quando a rede oferece mDNS. Reservar IP no roteador é opcional e só vale naquele roteador.

A autoridade vale por dez anos. Ao chegar perto do vencimento, será necessário substituí-la e instalar a nova nos aparelhos. API por HTTP é recusada para aparelhos remotos; HTTP em loopback é permitido para desenvolvimento e administração local. O desenvolvimento continua em `http://localhost:3181`, com proxy para 3182 e TLS de produção desabilitado nesse processo.

## Armazenamento e tentativas de acesso

Senhas usam `scrypt` assíncrono com N=32768, r=8, p=3, salt individual de 16 bytes e hash de 64 bytes. A concorrência é limitada a duas derivações e fila de até 64, protegendo o atendimento contra sobrecarga. Os hashes antigos são atualizados após um login válido. Senhas nunca são recuperáveis no banco.

O segredo TOTP é cifrado com AES-256-GCM usando a chave de 32 bytes de `C:\ProgramData\ComandaLoja\dados\security.key` (ou `COMANDA_SECURITY_KEY_FILE`). Códigos de recuperação são aleatórios e guardados apenas como SHA-256. TOTP já usado não pode ser repetido, inclusive em outra sessão. Os relógios do Windows e do celular precisam estar corretos; há tolerância de um intervalo de 30 segundos.

Falhas geram atrasos temporários por conta, aparelho/IP e IP, persistidos em `login_limits`. Os limites iniciais são 5 falhas na conta, 10 no aparelho/IP e 60 no IP em uma janela de 15 minutos. A espera começa em 30 segundos e cresce até 15 minutos. Um login válido limpa os contadores da própria conta e aparelho; o contador geral do IP continua decaindo. Isso evita que poucos erros de um atendente bloqueiem toda a equipe. Login, códigos MFA e confirmação de identidade usam esse controle. A recuperação por email compartilha o intervalo persistente de cinco minutos entre os envios da conta. As mensagens de login não revelam se a conta existe.

Sessões usam tokens aleatórios, guardados como hash no SQLite. Cookies são HttpOnly, SameSite=Strict e Secure em HTTPS. Alterações autenticadas exigem o token CSRF vinculado à sessão e validam a origem. Hostname, origem, IP do cliente e permissões são verificados no servidor.

## Auditoria e cópias

O **Histórico de segurança**, exclusivo do administrador, mantém eventos dos últimos 90 dias: criação, remoção, reativação, redefinição, login, falhas, confirmações, recuperações, revogações e ações sensíveis. Informa horário, responsáveis quando conhecidos, IP e navegador. Não registra senhas, segredos TOTP, códigos de recuperação ou tokens secretos de sessão.

O banco de produção e a chave ficam em `C:\ProgramData\ComandaLoja\dados`. A tarefa diária grava juntos uma cópia consistente do SQLite, `security.key` e hashes SHA-256 em `D:\ComandaLojaBackup`, outro disco físico do mesmo computador. O servidor também faz snapshots por hora. Mantenha uma cópia adicional em dispositivo externo ou destino remoto protegido para sobreviver à perda do computador inteiro. Nunca versione banco, chave ou credenciais do Tunnel no GitHub.

Antes de restaurar, pare a tarefa `ComandaLoja`, preserve o diretório atual e restaure banco e chave correspondentes da mesma pasta datada. Confirme a integridade e o movimento antes de liberar vendas.

## Confirmação administrativa por email

O administrador com email cadastrado recebe um código de seis dígitos após validar a senha. Esse código substitui o aplicativo autenticador para essa conta. Ele expira em cinco minutos, permite cinco tentativas e é consumido uma vez. Um novo envio exige cinco minutos desde a última solicitação da conta. O prazo é compartilhado entre login e confirmação de operações, fica no banco e permanece após atualizar a página, trocar de navegador, consumir o código ou reiniciar a aplicação. Os códigos ficam vinculados ao navegador, email e versão da senha. A confirmação de operações também exige a sessão original.

O banco guarda uma autenticação HMAC do código, usando a chave de segurança local. O código completo segue apenas no email. O envio SMTP exige `COMANDA_SMTP_HOST`, `COMANDA_SMTP_USER`, `COMANDA_SMTP_PASSWORD`, `COMANDA_EMAIL_FROM` e, opcionalmente, `COMANDA_SMTP_PORT` no arquivo local `C:\ProgramData\ComandaLoja\comanda-loja.env`. A porta padrão é 465. A porta 587 usa STARTTLS obrigatório. Credenciais incorretas ou serviço indisponível impedem a emissão de uma sessão.

A confirmação continua permitindo lembrar o navegador por 16 horas. Códigos de recuperação do autenticador continuam disponíveis como segundo fator no login com TOTP.
