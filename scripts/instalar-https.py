#!/usr/bin/env python3
"""Instala HTTPS na porta 443; o systemd entrega o socket ao Node sem executar a aplicação como root."""
from pathlib import Path
import argparse
import grp
import os
import pwd
import re
import shlex
import shutil
import socket
import ssl
import subprocess
import sys
import time

MARKER = '# Gerado pelo Comanda: HTTPS local com socket systemd\n'
DOMAIN = 'pedidos.macburguerdojoaquim.com.br'

def quote(value):
    return '"' + str(value).replace('\\', '\\\\').replace('"', '\\"').replace('%', '%%').replace('$', '$$') + '"'

def build_units(project, node, home, username, group):
    socket_unit = MARKER + (
        '[Unit]\nDescription=Comanda - entrada HTTPS local na porta 443\n\n'
        '[Socket]\nListenStream=0.0.0.0:443\nAccept=no\nFileDescriptorName=https\n'
        'Service=comanda-loja.service\n\n[Install]\nWantedBy=sockets.target\n'
    )
    service_unit = MARKER + (
        '[Unit]\nDescription=Comanda - frente de loja HTTPS\n'
        'Requires=comanda-loja.socket\nAfter=network.target comanda-loja.socket\n\n'
        '[Service]\nType=simple\n'
        f'User={username}\nGroup={group}\n'
        f'ExecStart={quote(node)} {quote(project / "server.mjs")}\n'
        f'Environment=HOME={quote(home)}\nEnvironmentFile={quote(home / ".config/comanda-loja.env")}\n'
        'Restart=on-failure\nRestartSec=3\nUMask=0077\nNoNewPrivileges=yes\nPrivateTmp=yes\n'
        'RestrictSUIDSGID=yes\nCapabilityBoundingSet=\n'
    )
    return {'comanda-loja.socket': socket_unit, 'comanda-loja.service': service_unit}

def read_settings(file):
    settings = {}
    for line in file.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith('#') or '=' not in line:
            continue
        key, value = line.split('=', 1)
        values = shlex.split(value, comments=True)
        settings[key.removeprefix('export ').strip()] = ''.join(values)
    return settings

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='Verifica e mostra o plano sem alterar serviços.')
    parser.add_argument('--user', default=os.environ.get('SUDO_USER') or pwd.getpwuid(os.getuid()).pw_name)
    parser.add_argument('--node', help='Caminho absoluto do Node.js 24 ou superior.')
    parser.add_argument('--domain', default=DOMAIN)
    args = parser.parse_args()
    if args.user == 'root':
        raise SystemExit('Informe --user com o usuário comum que mantém o projeto.')
    account = pwd.getpwnam(args.user)
    home = Path(account.pw_dir)
    project = Path(__file__).resolve().parents[1]
    known_node = home / '.nvm/versions/node/v24.19.0/bin/node'
    node = Path(args.node or (str(known_node) if known_node.is_file() else shutil.which('node') or '')).resolve()
    if not node.is_file() or not os.access(node, os.X_OK):
        raise SystemExit('Node.js não localizado. Informe --node com o caminho exibido por command -v node.')
    if not re.fullmatch(r'[a-z0-9-]+(?:\.[a-z0-9-]+)+', args.domain):
        raise SystemExit('Domínio inválido.')
    config = home / '.config/comanda-loja.env'
    if not config.is_file() or not (project / 'dist/index.html').is_file():
        raise SystemExit('Prepare o HTTPS e execute npm run build antes da instalação.')
    settings = read_settings(config)
    hosts = [host.strip() for host in settings.get('COMANDA_LOCAL_HOSTS', '').split(',')]
    if args.domain not in hosts or settings.get('COMANDA_HTTPS_DOMAIN') != args.domain or settings.get('COMANDA_PUBLIC_HOST'):
        raise SystemExit('Execute primeiro, como usuário comum: node scripts/configurar-dominio.mjs ' + args.domain)
    # O próprio usuário do serviço deve conseguir ler o certificado e a chave.
    env = {**os.environ, 'HOME': str(home), 'USER': args.user,
           'XDG_RUNTIME_DIR': f'/run/user/{account.pw_uid}',
           'DBUS_SESSION_BUS_ADDRESS': f'unix:path=/run/user/{account.pw_uid}/bus'}
    identity = {'user': account.pw_uid, 'group': account.pw_gid, 'extra_groups': []} if os.geteuid() == 0 else {}
    validation = r'''
      const fs = require('node:fs'), crypto = require('node:crypto');
      if (Number(process.versions.node.split('.')[0]) < 24) throw Error('Node.js 24 ou superior é necessário.');
      const certificate = new crypto.X509Certificate(fs.readFileSync(process.argv[1]));
      const key = crypto.createPrivateKey(fs.readFileSync(process.argv[2]));
      if (!certificate.checkHost(process.argv[3]) || !certificate.checkPrivateKey(key) || Date.parse(certificate.validTo) <= Date.now())
        throw Error('Certificado inválido para o domínio ou chave incorreta.');
    '''
    subprocess.run([str(node), '-e', validation, settings.get('COMANDA_TLS_CERT', ''),
                    settings.get('COMANDA_TLS_KEY', ''), args.domain], env=env, check=True, **identity)
    units = build_units(project, node, home, args.user, grp.getgrgid(account.pw_gid).gr_name)
    for name in units:
        dest = Path('/etc/systemd/system') / name
        if dest.exists() and not dest.read_text().startswith(MARKER):
            raise SystemExit(f'{dest} já existe e não foi gerado por este instalador. Nenhum serviço foi alterado.')
    print('Plano: socket HTTPS 443; aplicação executada como ' + args.user + '; rede local preservada.')
    print('Endereço: https://' + args.domain)
    if settings.get('COMANDA_LOCAL_TLS_DIR'):
        print('Certificado atual é local. HTTPS reconhecido sem instalação nos celulares ainda depende do certificado público.')
    if args.check:
        for name, content in units.items():
            print('\n' + str(Path('/etc/systemd/system') / name) + '\n' + content)
        return
    if os.geteuid() != 0:
        raise SystemExit('Para ativar a porta 443, execute este instalador com sudo.')
    # Não altera o serviço atual se a porta já pertence a outro programa.
    previous_system = subprocess.run(['systemctl', 'is-active', '--quiet', 'comanda-loja.socket']).returncode == 0
    if not previous_system:
        with socket.socket() as probe:
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                probe.bind(('0.0.0.0', 443))
            except OSError:
                raise SystemExit('A porta 443 está ocupada. Nenhum serviço foi alterado.')
    def userctl(*arguments, check=False):
        return subprocess.run(['systemctl', '--user', *arguments], env=env, check=check,
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **identity)
    previous_user_active = userctl('is-active', '--quiet', 'comanda-loja.service').returncode == 0
    previous_user_enabled = userctl('is-enabled', '--quiet', 'comanda-loja.service').returncode == 0
    old_files = {name: (Path('/etc/systemd/system') / name).read_text() if (Path('/etc/systemd/system') / name).exists() else None for name in units}
    user_changed = False
    try:
        if previous_user_active or previous_user_enabled:
            user_changed = True
            userctl('disable', '--now', 'comanda-loja.service', check=True)
        if previous_system:
            subprocess.run(['systemctl', 'stop', 'comanda-loja.service', 'comanda-loja.socket'], check=True)
        for name, content in units.items():
            dest = Path('/etc/systemd/system') / name
            temporary = dest.with_suffix(dest.suffix + '.comanda-tmp')
            temporary.write_text(content)
            temporary.chmod(0o644)
            temporary.replace(dest)
        subprocess.run(['systemctl', 'daemon-reload'], check=True)
        subprocess.run(['systemctl', 'enable', '--now', 'comanda-loja.socket'], check=True)
        subprocess.run(['systemctl', 'start', 'comanda-loja.service'], check=True)
        context = ssl.create_default_context()
        if settings.get('COMANDA_CA_CERT'):
            context.load_verify_locations(settings['COMANDA_CA_CERT'])
        verified = False
        for _ in range(20):
            try:
                with socket.create_connection(('127.0.0.1', 443), timeout=2) as connection:
                    with context.wrap_socket(connection, server_hostname=args.domain) as tls:
                        tls.sendall(('GET /api/session HTTP/1.1\r\nHost: ' + args.domain + '\r\nConnection: close\r\n\r\n').encode())
                        if tls.recv(4096).startswith(b'HTTP/1.1 200'):
                            verified = True
                            break
            except (OSError, ssl.SSLError):
                time.sleep(0.5)
        if not verified:
            raise RuntimeError('O teste HTTPS na porta 443 falhou.')
    except BaseException:
        subprocess.run(['systemctl', 'disable', '--now', 'comanda-loja.socket'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        subprocess.run(['systemctl', 'stop', 'comanda-loja.service'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for name, content in old_files.items():
            dest = Path('/etc/systemd/system') / name
            if content is None:
                dest.unlink(missing_ok=True)
            else:
                dest.write_text(content)
        subprocess.run(['systemctl', 'daemon-reload'], check=True)
        if previous_system:
            subprocess.run(['systemctl', 'enable', '--now', 'comanda-loja.socket'], check=True)
            subprocess.run(['systemctl', 'start', 'comanda-loja.service'], check=True)
        if user_changed:
            if previous_user_enabled:
                userctl('enable', 'comanda-loja.service', check=True)
            if previous_user_active:
                userctl('start', 'comanda-loja.service', check=True)
        raise
    print('HTTPS na porta 443 validado. Serviço automático do sistema ativado.')
    print('Acompanhar: sudo systemctl status comanda-loja.service comanda-loja.socket')
    print('O acesso pelo domínio também depende da propagação do DNS e do IP do Linux na rede.')

if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError, RuntimeError) as error:
        sys.exit(str(error))
