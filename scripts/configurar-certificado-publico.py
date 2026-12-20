#!/usr/bin/env python3
"""Emite o certificado público com DNS Cloudflare e ativa a renovação automática."""
import argparse
import getpass
import grp
import json
import os
from pathlib import Path
import pwd
import re
import shlex
import socket
import ssl
import subprocess
import sys
import tempfile
import time

DOMAIN = 'pedidos.macburguerdojoaquim.com.br'
ZONE = 'macburguerdojoaquim.com.br'
MARKER = '# Gerado pelo Comanda: renovação de certificado público\n'
TLS_KEYS = ('COMANDA_TLS_KEY', 'COMANDA_TLS_CERT', 'COMANDA_LOCAL_TLS_DIR', 'COMANDA_CA_CERT')


def read_settings(config):
    result = {}
    for raw in config.read_text().splitlines():
        line = raw.strip()
        if not line or line.startswith('#') or '=' not in line:
            continue
        key, value = line.split('=', 1)
        result[key.removeprefix('export ').strip()] = ''.join(shlex.split(value, comments=True))
    return result


def secure_write(file, text):
    file.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode='w', dir=file.parent, delete=False) as handle:
            temporary = Path(handle.name)
            os.chmod(temporary, 0o600)
            handle.write(text)
            handle.flush()
            os.fsync(handle.fileno())
        temporary.replace(file)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def save_settings(config, values):
    pattern = re.compile(r'^\s*(?:export\s+)?(' + '|'.join(re.escape(key) for key in values) + r')\s*=')
    lines = [line for line in config.read_text().splitlines() if not pattern.match(line)]
    lines.extend(key + '=' + json.dumps(value) for key, value in values.items())
    secure_write(config, '\n'.join(lines) + '\n')


def paths(home):
    state = home / '.local/share/comanda-certbot'
    lineage = state / 'config/live' / DOMAIN
    return {
        'state': state, 'certbot': state / 'venv/bin/certbot',
        'config': home / '.config/comanda-loja.env',
        'credentials': home / '.config/comanda-loja/cloudflare.ini',
        'backup': home / '.config/comanda-loja/tls-anterior.json',
        'certificate': lineage / 'cert.pem', 'chain': lineage / 'fullchain.pem', 'key': lineage / 'privkey.pem',
    }


def certbot_arguments(p):
    return ['--config-dir', str(p['state'] / 'config'), '--work-dir', str(p['state'] / 'work'),
            '--logs-dir', str(p['state'] / 'logs')]


def public_trust_bundle(p):
    if p.get('trust_bundle'):
        return p['trust_bundle']
    result = subprocess.run([str(p['certbot'].parent / 'python'), '-c', 'import certifi; print(certifi.where())'],
                            capture_output=True, text=True, check=True)
    return Path(result.stdout.strip())


def verify_public_certificate(p):
    # Usa o pacote Mozilla do certifi, sem misturar autoridades locais instaladas no Linux.
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(p['chain'], p['key'])
    subprocess.run(['openssl', 'verify', '-purpose', 'sslserver', '-verify_hostname', DOMAIN,
                    '-CAfile', str(public_trust_bundle(p)), '-no-CApath', '-no-CAstore',
                    '-untrusted', str(p['chain']), str(p['certificate'])], check=True, capture_output=True, text=True)


def prepare(home):
    p = paths(home)
    settings = read_settings(p['config'])
    hosts = [host.strip() for host in settings.get('COMANDA_LOCAL_HOSTS', '').split(',')]
    if DOMAIN not in hosts or settings.get('COMANDA_PUBLIC_HOST'):
        raise ValueError('Configure primeiro o domínio com acesso restrito à rede local.')
    if not p['certbot'].is_file():
        raise ValueError('O Certbot precisa ser instalado no ambiente comanda-certbot antes de continuar.')
    for name in ('config', 'work', 'logs'):
        folder = p['state'] / name
        folder.mkdir(parents=True, exist_ok=True, mode=0o700)
        folder.chmod(0o700)
    if not p['credentials'].is_file():
        if not sys.stdin.isatty():
            raise ValueError('Execute em um terminal interativo para informar a credencial com entrada oculta.')
        print('Crie um token de usuário da Cloudflare com Zone / DNS / Edit somente para ' + ZONE + '.', flush=True)
        print('O token será salvo com permissão 600 somente neste computador. Não o envie pelo chat.', flush=True)
        token = getpass.getpass('Token da Cloudflare (entrada oculta): ').strip()
        if not re.fullmatch(r'[A-Za-z0-9_.=\-]{20,512}', token):
            raise ValueError('Formato de token inválido. Copie o token completo da Cloudflare.')
        secure_write(p['credentials'], 'dns_cloudflare_api_token = ' + token + '\n')
        token = None
    if p['credentials'].is_symlink() or p['credentials'].stat().st_uid != os.getuid():
        raise ValueError('O arquivo da credencial deve pertencer ao usuário da loja e não pode ser um link.')
    p['credentials'].chmod(0o600)
    existing = False
    if p['certificate'].is_file() and (p['state'] / 'config/renewal' / (DOMAIN + '.conf')).is_file():
        try:
            verify_public_certificate(p)
            existing = True
        except (OSError, ssl.SSLError, subprocess.CalledProcessError):
            pass
    if not existing:
        if not sys.stdin.isatty():
            raise ValueError('O primeiro certificado precisa ser solicitado em um terminal interativo.')
        print('Informe o e-mail para cadastrar sua conta na Let’s Encrypt. Ele será enviado à certificadora.', flush=True)
        email = input('E-mail: ').strip()
        if not re.fullmatch(r'[^@\s]+@[^@\s]+\.[^@\s]+', email):
            raise ValueError('Informe um e-mail válido.')
        print('O Certbot solicitará o aceite dos termos da Let’s Encrypt. Leia e responda no terminal.', flush=True)
        # O usuário responde ao aceite dos termos: não usamos --agree-tos na primeira emissão.
        command = [str(p['certbot']), 'certonly', '--dns-cloudflare',
                   '--dns-cloudflare-credentials', str(p['credentials']), '--dns-cloudflare-propagation-seconds', '60',
                   '--preferred-challenges', 'dns-01', '--server', 'https://acme-v02.api.letsencrypt.org/directory',
                   '--cert-name', DOMAIN, '-d', DOMAIN, '--email', email, '--no-eff-email', *certbot_arguments(p)]
        subprocess.run(command, check=True)
        verify_public_certificate(p)
    if not p['backup'].exists():
        secure_write(p['backup'], json.dumps({key: settings.get(key, '') for key in TLS_KEYS}) + '\n')
    save_settings(p['config'], {'COMANDA_TLS_KEY': str(p['key']), 'COMANDA_TLS_CERT': str(p['chain']),
                               'COMANDA_LOCAL_TLS_DIR': '', 'COMANDA_CA_CERT': ''})
    print('Certificado público validado e configuração do servidor preparada.', flush=True)


def unit_quote(value):
    return '"' + str(value).replace('\\', '\\\\').replace('"', '\\"').replace('%', '%%').replace('$', '$$') + '"'


def renewal_units(p, username, group):
    command = [str(p['certbot']), 'renew', '--non-interactive', '--quiet', *certbot_arguments(p)]
    service = MARKER + (
        '[Unit]\nDescription=Comanda - renovar certificado HTTPS público\nAfter=network-online.target\n'
        'Wants=network-online.target\n\n[Service]\nType=oneshot\n'
        f'User={username}\nGroup={group}\nEnvironment=HOME={unit_quote(p["state"].parents[2])}\n'
        'ExecStart=' + ' '.join(unit_quote(part) for part in command) + '\n'
        'UMask=0077\nNoNewPrivileges=yes\nPrivateTmp=yes\nCapabilityBoundingSet=\n'
    )
    timer = MARKER + (
        '[Unit]\nDescription=Comanda - verificar renovação HTTPS duas vezes por dia\n\n'
        '[Timer]\nOnCalendar=*-*-* 03,15:00:00\nRandomizedDelaySec=30min\nPersistent=true\n'
        'Unit=comanda-certificado.service\n\n[Install]\nWantedBy=timers.target\n'
    )
    return {'comanda-certificado.service': service, 'comanda-certificado.timer': timer}


def public_endpoint_ready(trust_bundle):
    context = ssl.create_default_context(cafile=str(trust_bundle))
    with socket.create_connection(('127.0.0.1', 443), timeout=3) as connection:
        with context.wrap_socket(connection, server_hostname=DOMAIN) as tls:
            tls.sendall(('GET /api/session HTTP/1.1\r\nHost: ' + DOMAIN + '\r\nConnection: close\r\n\r\n').encode())
            return tls.recv(4096).startswith(b'HTTP/1.1 200')


def activate(account):
    if os.geteuid() != 0:
        raise ValueError('A ativação e a renovação automática no boot exigem sudo.')
    home = Path(account.pw_dir)
    p = paths(home)
    verify_public_certificate(p)
    settings = read_settings(p['config'])
    if (settings.get('COMANDA_TLS_KEY') != str(p['key']) or settings.get('COMANDA_TLS_CERT') != str(p['chain'])
            or settings.get('COMANDA_LOCAL_TLS_DIR') or settings.get('COMANDA_CA_CERT')):
        raise ValueError('Execute a preparação do certificado antes da ativação.')
    for file in (p['credentials'], p['key'].resolve()):
        if file.stat().st_uid != account.pw_uid or file.stat().st_mode & 0o077:
            raise ValueError('A credencial e a chave devem pertencer ao usuário da loja, com permissão 600.')
    units = renewal_units(p, account.pw_name, grp.getgrgid(account.pw_gid).gr_name)
    timer_active = subprocess.run(['systemctl', 'is-active', '--quiet', 'comanda-certificado.timer'],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0
    timer_enabled = subprocess.run(['systemctl', 'is-enabled', '--quiet', 'comanda-certificado.timer'],
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0
    previous = {}
    for name in units:
        dest = Path('/etc/systemd/system') / name
        previous[name] = dest.read_text() if dest.exists() else None
        if previous[name] is not None and not previous[name].startswith(MARKER):
            raise ValueError('Já existe uma unidade de renovação que não pertence a este instalador.')
    with tempfile.TemporaryDirectory(prefix='comanda-renovacao-') as directory:
        files = []
        for name, content in units.items():
            file = Path(directory) / name
            file.write_text(content)
            files.append(str(file))
        subprocess.run(['systemd-analyze', 'verify', '--man=no', *files], check=True)
    try:
        for name, content in units.items():
            dest = Path('/etc/systemd/system') / name
            temporary = dest.with_suffix(dest.suffix + '.tmp')
            temporary.write_text(content)
            temporary.chmod(0o644)
            temporary.replace(dest)
        subprocess.run(['systemctl', 'daemon-reload'], check=True)
        subprocess.run(['systemctl', 'restart', 'comanda-loja.service'], check=True)
        ready = False
        for _ in range(20):
            try:
                if public_endpoint_ready(public_trust_bundle(p)):
                    ready = True
                    break
            except (OSError, ssl.SSLError):
                time.sleep(0.5)
        if not ready:
            raise RuntimeError('O servidor não apresentou o certificado público corretamente.')
        subprocess.run(['systemctl', 'enable', '--now', 'comanda-certificado.timer'], check=True)
    except BaseException:
        subprocess.run(['systemctl', 'disable', '--now', 'comanda-certificado.timer'],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for name, content in previous.items():
            dest = Path('/etc/systemd/system') / name
            if content is None:
                dest.unlink(missing_ok=True)
            else:
                dest.write_text(content)
        subprocess.run(['systemctl', 'daemon-reload'], check=True)
        if timer_enabled:
            subprocess.run(['systemctl', 'enable', 'comanda-certificado.timer'], check=True)
        if timer_active:
            subprocess.run(['systemctl', 'start', 'comanda-certificado.timer'], check=True)
        if p['backup'].is_file():
            save_settings(p['config'], json.loads(p['backup'].read_text()))
            os.chown(p['config'], account.pw_uid, account.pw_gid)
            subprocess.run(['systemctl', 'restart', 'comanda-loja.service'], check=False)
        raise
    p['backup'].unlink(missing_ok=True)
    print('HTTPS reconhecido pelas autoridades públicas: validado.')
    print('Renovação automática: comanda-certificado.timer, duas verificações por dia.')
    print('A página de distribuição do certificado local foi desativada.')
    print('Acesse na rede da loja: https://' + DOMAIN)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--preparar', action='store_true', help='Somente emitir e preparar, sem ativação privilegiada.')
    parser.add_argument('--ativar', action='store_true', help='Ativar um certificado já emitido.')
    parser.add_argument('--check', action='store_true', help='Conferir pré-requisitos sem solicitar certificado.')
    args = parser.parse_args()
    username = os.environ.get('SUDO_USER') if os.geteuid() == 0 else getpass.getuser()
    if not username or username == 'root':
        raise ValueError('Execute a partir da conta comum da loja, usando sudo para a configuração completa.')
    account = pwd.getpwnam(username)
    home = Path(account.pw_dir)
    p = paths(home)
    if args.check:
        print('Domínio: ' + DOMAIN)
        print('Certbot: ' + ('instalado' if p['certbot'].is_file() else 'pendente'))
        print('Credencial Cloudflare: ' + ('arquivo presente' if p['credentials'].is_file() else 'será solicitada no terminal'))
        print('Certificado público: ' + ('arquivo presente' if p['chain'].is_file() else 'ainda não emitido'))
        return
    if args.ativar:
        activate(account)
    elif args.preparar or os.geteuid() != 0:
        prepare(home)
        print('Para ativar, execute este script com sudo e --ativar.')
    else:
        # A emissão e os arquivos secretos pertencem ao usuário comum, mesmo com sudo na entrada.
        env = {**os.environ, 'HOME': str(home), 'USER': username, 'LOGNAME': username}
        subprocess.run([sys.executable, str(Path(__file__).resolve()), '--preparar'], check=True, env=env,
                       user=account.pw_uid, group=account.pw_gid, extra_groups=[])
        activate(account)


if __name__ == '__main__':
    os.umask(0o077)
    try:
        main()
    except (EOFError, KeyboardInterrupt):
        sys.exit('Configuração cancelada; o certificado anterior permanece disponível.')
    except (OSError, ValueError, RuntimeError, ssl.SSLError, subprocess.CalledProcessError) as error:
        if isinstance(error, subprocess.CalledProcessError):
            sys.exit('A configuração não foi concluída. Confira a mensagem anterior do Certbot ou do serviço.')
        sys.exit(str(error))
