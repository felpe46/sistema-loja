# Domínio local e HTTPS sem informar porta

Endereço planejado: **https://pedidos.macburguerdojoaquim.com.br**.

O navegador usa automaticamente a porta TCP 443 quando o endereço começa com HTTPS e não informa uma porta. O projeto passa a aceitar um socket aberto pelo systemd nessa porta. A aplicação continua executada como o usuário comum do Linux, com o mesmo banco e com as permissões e verificações de rede existentes.

## Estado de preparação

A configuração do domínio e a instalação da porta são etapas separadas da emissão de um certificado público. Um certificado da autoridade local, mesmo contendo o domínio correto, continua exigindo confiança nos aparelhos. Para dispensar essa instalação nos celulares, o Linux precisa apresentar um certificado de autoridade pública reconhecida, como Let's Encrypt.

A porta 443 é privilegiada no Linux deste computador. O agente consegue preparar o código e verificar as unidades, mas a ativação no sistema exige a senha sudo do proprietário. Até essa ativação, o serviço do usuário permanece na porta 3180.

## Preparar e ativar

Como usuário comum, no diretório do projeto:

```sh
node scripts/configurar-dominio.mjs pedidos.macburguerdojoaquim.com.br
python3 scripts/instalar-https.py --check
```

O primeiro comando adiciona o domínio a `COMANDA_LOCAL_HOSTS` e define `COMANDA_HTTPS_DOMAIN` no arquivo `~/.config/comanda-loja.env`. As outras opções são preservadas. Se ainda estiver em uso a autoridade local, o certificado do servidor é atualizado para incluir também o domínio, mantendo a mesma autoridade. Se estiver configurado um certificado externo, o comando verifica que ele atende ao domínio.

O segundo comando verifica Node.js, arquivos e certificado e mostra as unidades propostas sem alterar serviços. Para ativar:

```sh
sudo python3 scripts/instalar-https.py
```

O instalador usa o Node.js 24 conhecido deste computador. Em outra instalação ou após trocar a versão do Node, informe o executável correto com `--node /caminho/absoluto/node`.

O instalador:

1. Confere que o usuário da aplicação consegue ler a chave e o certificado e que correspondem ao domínio.
2. Verifica que a porta 443 está disponível e que eventuais unidades existentes pertencem a este instalador.
3. Desativa o serviço antigo do usuário para evitar duplicidade.
4. Instala `/etc/systemd/system/comanda-loja.socket` e `/etc/systemd/system/comanda-loja.service`.
5. Ativa o socket na porta 443 e inicia a aplicação como o usuário da loja, sem capacidades administrativas.
6. Faz uma conexão TLS local com o nome do domínio e consulta `/api/session`, validando o certificado com a autoridade configurada.
7. Se a instalação falhar após alterar os serviços, restaura os arquivos anteriores e tenta reativar o serviço original.

Nenhum redirecionamento de porta é criado no roteador. O IP original do cliente chega ao Node, que continua recusando origens fora da rede permitida e cabeçalhos de proxy. `COMANDA_PUBLIC_HOST` deve permanecer ausente ou vazio neste modo. `COMANDA_LOCAL_HOSTS` autoriza o nome do domínio sem liberar acesso público.

## DNS e certificado público

Na Cloudflare, o registro `A` de `pedidos` aponta para o IPv4 do Linux na rede da loja, com **DNS only**, nuvem cinza. Reserve esse IP no roteador. A troca dos servidores DNS precisa estar publicada para os celulares resolverem o novo endereço.

### Assistente de emissão e renovação

O Certbot e o plugin `certbot-dns-cloudflare` foram instalados no ambiente dedicado `~/.local/share/comanda-certbot/venv`. Eles ficam separados das dependências da aplicação. Em outro computador, prepare esse ambiente como usuário comum:

```sh
python3 -m venv "$HOME/.local/share/comanda-certbot/venv"
"$HOME/.local/share/comanda-certbot/venv/bin/python" -m pip install certbot certbot-dns-cloudflare
```


Na Cloudflare, abra **API tokens**, crie um token de usuário com a política **Edit zone DNS** e limite os recursos à zona **macburguerdojoaquim.com.br**. A permissão necessária é **Zone / DNS / Edit**. Copie o token para usar somente no terminal do Linux; não o envie pelo chat nem o coloque no GitHub.

No terminal, execute:

```sh
sudo python3 "/home/felipe/sistema frente de loja /scripts/configurar-certificado-publico.py"
```

O assistente pede a senha sudo, o token com entrada oculta e o e-mail para a conta Let's Encrypt. O próprio Certbot apresenta os termos da certificadora para o usuário ler e aceitar no terminal. A primeira emissão não usa aceite automático de termos.

A emissão é feita como `felipe`; a credencial fica em `~/.config/comanda-loja/cloudflare.ini`, com permissão 600, e os certificados ficam na configuração privada do Certbot dentro de `~/.local/share/comanda-certbot/config`. O assistente verifica a correspondência entre chave e certificado e valida a cadeia e o nome do domínio com o pacote de autoridades públicas Mozilla distribuído pelo `certifi`, sem incluir a autoridade local da loja.

Somente após a validação ele altera as quatro opções TLS, preservando configurações de e-mail e demais opções. A fase administrativa reinicia o servidor e confere que a porta 443 apresenta um certificado publicamente reconhecido. Depois instala `comanda-certificado.service` e `comanda-certificado.timer` no systemd do sistema. O processo de renovação executa como o usuário comum, duas vezes ao dia, com atraso aleatório de até 30 minutos e recuperação de execuções perdidas. O timer funciona também antes do login no Linux, desde que o computador esteja ligado e com internet.

A renovação usa o mesmo token restrito da Cloudflare para validar o DNS. Mantenha essa credencial válida. Quando os arquivos forem renovados, o Node recarrega o par válido em até 15 segundos. A página HTTP da porta 3183 é desativada ao ativar o certificado público. Depois use **https://pedidos.macburguerdojoaquim.com.br** tanto no computador quanto nos celulares, todos na rede da loja; o certificado público cobre esse nome, e não `localhost` ou o IP privado.

Conferência posterior:

```sh
sudo systemctl status comanda-certificado.timer
sudo journalctl -u comanda-certificado.service -n 50
```

Para testar uma renovação com a certificadora de teste, como usuário comum:

```sh
"$HOME/.local/share/comanda-certbot/venv/bin/certbot" renew --dry-run \
  --config-dir "$HOME/.local/share/comanda-certbot/config" \
  --work-dir "$HOME/.local/share/comanda-certbot/work" \
  --logs-dir "$HOME/.local/share/comanda-certbot/logs"
```

Essa verificação precisa da credencial configurada e da conexão à internet. A opção `--check` do assistente confere apenas a presença dos pré-requisitos, sem criar registros DNS ou solicitar certificados.

O certificado público será emitido com validação DNS-01. A integração da Cloudflare pode criar temporariamente o registro TXT de validação, permitindo emitir e renovar certificados sem expor a aplicação na internet. O token deve ter permissão de edição DNS limitada ao domínio e ficar em arquivo local protegido, nunca no código ou no chat.

Depois de emitir o certificado público e disponibilizar a chave e a cadeia de certificados ao usuário do serviço, configure `~/.config/comanda-loja.env`:

```ini
COMANDA_TLS_KEY="/caminho/protegido/privkey.pem"
COMANDA_TLS_CERT="/caminho/protegido/fullchain.pem"
COMANDA_LOCAL_TLS_DIR=""
COMANDA_CA_CERT=""
COMANDA_LOCAL_HOSTS="pedidos.macburguerdojoaquim.com.br"
COMANDA_HTTPS_DOMAIN="pedidos.macburguerdojoaquim.com.br"
```

Os caminhos de chave e cadeia são exemplos; devem apontar para os arquivos reais. A chave deve pertencer ao usuário do serviço, com permissão 600 e diretório protegido. O processo de renovação deve atualizar os arquivos nesses caminhos. O servidor verifica mudanças de certificado a cada 15 segundos e recarrega um par válido sem interromper o atendimento. Um par inconsistente é recusado, preservando o certificado em memória até a próxima verificação.

A troca do caminho dos arquivos ou das variáveis de ambiente exige reiniciar o serviço:

```sh
sudo systemctl restart comanda-loja.service
```

Configurar `COMANDA_LOCAL_TLS_DIR=""` desativa a geração pela autoridade local. Configurar `COMANDA_CA_CERT=""` encerra a página de distribuição do certificado local na próxima inicialização. A emissão e a renovação pública só estarão ativas após configurar a integração DNS; adicionar o registro A sozinho não realiza essa etapa.

## Operação após instalar a porta 443

```sh
sudo systemctl status comanda-loja.service comanda-loja.socket
sudo journalctl -u comanda-loja.service -n 50
sudo systemctl restart comanda-loja.service
```

O serviço deixa de ser gerenciado por `systemctl --user` e passa a ser gerenciado pelo systemd do sistema. O processo da aplicação continua pertencendo ao usuário comum. A instalação habilita o socket no boot.

Para voltar ao serviço anterior em 3180:

```sh
sudo systemctl disable --now comanda-loja.socket
sudo systemctl stop comanda-loja.service
systemctl --user enable --now comanda-loja.service
```

O desenvolvimento permanece em `http://localhost:3181`, com API em 3182. Após atualizações de código, faça o build e reinicie apenas o serviço de produção correspondente ao modo instalado.

Referências: [sockets do systemd](https://www.freedesktop.org/software/systemd/man/latest/systemd.socket.html), [Node.js: server.listen](https://nodejs.org/docs/latest-v24.x/api/net.html#serverlistenoptions-callback), [Certbot com DNS Cloudflare](https://certbot-dns-cloudflare.readthedocs.io/en/stable/).
