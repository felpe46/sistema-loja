import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { promisify, parseEnv } from 'node:util';
import path from 'node:path';
import os from 'node:os';
import https from 'node:https';
import { X509Certificate } from 'node:crypto';
import { listenerOptions } from '../backend/infrastructure/listener.mjs';
import { readTlsContext } from '../backend/infrastructure/tls-context.mjs';
import { hostname } from '../backend/domain/hostname.mjs';
import { ensureLocalTls } from '../backend/infrastructure/local-tls.mjs';
const exec = promisify(execFile);
const root = path.resolve(import.meta.dirname, '..');
const linuxTest = process.platform === 'linux' ? test : test.skip;

test('socket herdado exige PID correto, um único descritor e nome HTTPS', () => {
  assert.deepEqual(listenerOptions(3180, '127.0.0.1', {}, 42), { port: 3180, host: '127.0.0.1' });
  assert.deepEqual(listenerOptions(3180, '127.0.0.1', { LISTEN_PID: '42', LISTEN_FDS: '1', LISTEN_FDNAMES: 'https' }, 42), { fd: 3 });
  assert.deepEqual(listenerOptions(3180, '127.0.0.1', { LISTEN_PID: '41', LISTEN_FDS: '1' }, 42), { port: 3180, host: '127.0.0.1' });
  for (const values of [{ LISTEN_FDS: '2' }, { LISTEN_FDS: '0' }, { LISTEN_FDS: '1', LISTEN_FDNAMES: 'outro' }])
    assert.throws(() => listenerOptions(3180, '', { LISTEN_PID: '42', ...values }, 42), /socket/);
});
test('domínio aceita FQDN e recusa protocolo, porta, caminhos e injeção de configuração', () => {
  assert.equal(hostname(' Pedidos.Example.Test '), 'pedidos.example.test');
  for (const input of ['https://example.test', 'example.test:443', 'example.test/path', 'example.test\nIP:1.1.1.1', '*.example.test', '127.0.0.1', '-example.test', 'localhost'])
    assert.throws(() => hostname(input));
});

linuxTest('configuração de domínio preserva opções e acrescenta SAN sem liberar acesso público', { timeout: 20000 }, async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'comanda-domain-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const tls = await ensureLocalTls(path.join(dir, 'tls'), { dns: ['localhost'], ips: ['127.0.0.1'] });
  const file = path.join(dir, 'config.env');
  await writeFile(file, ['# Configuração preservada', 'COMANDA_BACKUP_DIR="/media/backup da loja"',
    'COMANDA_LOCAL_TLS_DIR=' + JSON.stringify(path.dirname(tls.key)), 'COMANDA_TLS_KEY=' + JSON.stringify(tls.key),
    'COMANDA_TLS_CERT=' + JSON.stringify(tls.cert)].join('\n'), { mode: 0o600 });
  const env = { ...process.env, COMANDA_CONFIG_FILE: file, COMANDA_LOCAL_HOSTS: '', COMANDA_PUBLIC_HOST: '' };
  await exec(process.execPath, ['scripts/configurar-dominio.mjs', 'pedidos.example.test'], { cwd: root, env });
  const settings = parseEnv(await readFile(file, 'utf8'));
  assert.equal(settings.COMANDA_LOCAL_HOSTS, 'pedidos.example.test');
  assert.equal(settings.COMANDA_HTTPS_DOMAIN, 'pedidos.example.test');
  assert.equal(settings.COMANDA_PUBLIC_HOST, undefined);
  assert.equal(settings.COMANDA_BACKUP_DIR, '/media/backup da loja');
  assert.match(await readFile(file, 'utf8'), /# Configuração preservada/);
  assert.ok(new X509Certificate(await readFile(tls.cert)).checkHost('pedidos.example.test'));
  const before = readTlsContext(tls.key, tls.cert);
  await exec(process.execPath, ['scripts/configurar-dominio.mjs', 'pedidos.example.test'], { cwd: root, env });
  assert.equal(readTlsContext(tls.key, tls.cert).signature, before.signature);
});

linuxTest('HTTPS recebe socket de outro processo e preserva endereço do cliente e proteção de origem', { timeout: 20000 }, async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'comanda-socket-'));
  const tls = await ensureLocalTls(path.join(dir, 'tls'), { dns: ['localhost', 'pedidos.example.test'], ips: ['127.0.0.1'] });
  // O lançador representa o protocolo de socket activation do systemd, sem precisar de root nos testes.
  const launcher = `import os,socket,sys
s=socket.socket();s.bind(('127.0.0.1',0));s.listen(128)
if s.fileno()!=3:os.dup2(s.fileno(),3)
os.set_inheritable(3,True)
os.environ['LISTEN_PID']=str(os.getpid());os.environ['LISTEN_FDS']='1';os.environ['LISTEN_FDNAMES']='https'
os.execv(sys.argv[1],[sys.argv[1],sys.argv[2]])`;
  const child = spawn('python3', ['-c', launcher, process.execPath, path.join(root, 'server.mjs')], {
    env: { ...process.env, COMANDA_DATA: dir, COMANDA_HOST: '127.0.0.1', COMANDA_BACKUP_DIR: '',
      COMANDA_TLS_KEY: tls.key, COMANDA_TLS_CERT: tls.cert, COMANDA_LOCAL_TLS_DIR: '', COMANDA_CA_CERT: '',
      COMANDA_LOCAL_HOSTS: 'pedidos.example.test', COMANDA_PUBLIC_HOST: '', COMANDA_HTTPS_DOMAIN: 'pedidos.example.test', PORT: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let errors = ''; child.stderr.on('data', (chunk) => { errors += chunk; });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) { const ended = once(child, 'exit'); child.kill(); await ended; }
    await rm(dir, { recursive: true, force: true });
  });
  const [ready] = await once(child.stdout, 'data'), port = Number(String(ready).match(/porta (\d+)/)[1]);
  const ca = await readFile(tls.caCert);
  const get = (headers = {}, localAddress) => new Promise((resolve, reject) => {
    https.get({ hostname: '127.0.0.1', port, path: '/api/session', servername: 'pedidos.example.test', ca,
      headers: { host: 'pedidos.example.test', ...headers }, ...(localAddress ? { localAddress } : {}) }, (res) => {
      let data = ''; res.on('data', (value) => data += value); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, data }));
    }).on('error', reject);
  });
  const valid = await get(); assert.equal(valid.status, 200); assert.equal(JSON.parse(valid.data).user, null);
  assert.ok(valid.headers['set-cookie'].every((value) => value.includes('Secure')));
  assert.equal((await get({ host: 'outro.example.test' })).status, 403);
  assert.equal((await get({ 'x-forwarded-for': '192.168.1.20' })).status, 403);
  assert.equal((await get({}, '127.0.0.2')).status, 403);
  assert.equal(errors, '');
});

linuxTest('unidades de produção abrem 443 no systemd e executam o aplicativo sem privilégios', async (t) => {
  const code = `import importlib.util,pathlib,json,sys
spec=importlib.util.spec_from_file_location('installer',sys.argv[1]);mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
print(json.dumps(mod.build_units(pathlib.Path(sys.argv[2]),pathlib.Path(sys.argv[3]),pathlib.Path('/home/felipe'),'felipe','felipe')))`;
  const result = await exec('python3', ['-c', code, path.join(root, 'scripts/instalar-https.py'), root, process.execPath]);
  const units = JSON.parse(result.stdout), service = units['comanda-loja.service'];
  assert.match(units['comanda-loja.socket'], /ListenStream=0\.0\.0\.0:443/);
  assert.match(units['comanda-loja.socket'], /FileDescriptorName=https/);
  assert.match(service, /User=felipe\n/); assert.match(service, /NoNewPrivileges=yes/);
  assert.match(service, /CapabilityBoundingSet=\n/);
  assert.ok(service.includes('server.mjs"'));
  assert.ok(!service.includes('User=root'));
  const dir = await mkdtemp(path.join(os.tmpdir(), 'comanda-unit-validation-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const files = [];
  for (const [name, content] of Object.entries(units)) {
    const file = path.join(dir, name); await writeFile(file, content); files.push(file);
  }
  await exec('systemd-analyze', ['verify', '--man=no', ...files]);
});
