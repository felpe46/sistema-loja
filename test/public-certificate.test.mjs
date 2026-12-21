import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ensureLocalTls } from '../backend/infrastructure/local-tls.mjs';
const exec = promisify(execFile);
const script = path.resolve('scripts/configurar-certificado-publico.py');
const linuxTest = process.platform === 'linux' ? test : test.skip;
const load = `import importlib.util,sys,pathlib,json,os,stat,subprocess
sys.dont_write_bytecode=True
spec=importlib.util.spec_from_file_location('public_cert',sys.argv[1]);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
`;

linuxTest('configuração pública preserva opções da loja e protege os arquivos de credenciais', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'comanda-public-config-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const program = load + `folder=pathlib.Path(sys.argv[2]);config=folder/'comanda.env'
config.write_text('# manter comentário\\nCOMANDA_SMTP_PASSWORD="senha-com-#-e-espaco teste"\\nCOMANDA_TLS_KEY="/caminho/antigo"\\nexport COMANDA_CA_CERT="/ca/antiga"\\n')
module.save_settings(config,{'COMANDA_TLS_KEY':'/novo caminho/key.pem','COMANDA_CA_CERT':''})
values=module.read_settings(config)
assert values['COMANDA_SMTP_PASSWORD']=='senha-com-#-e-espaco teste'
assert values['COMANDA_TLS_KEY']=='/novo caminho/key.pem'
assert values['COMANDA_CA_CERT']==''
assert config.read_text().count('COMANDA_TLS_KEY=')==1
assert '# manter comentário' in config.read_text()
assert stat.S_IMODE(config.stat().st_mode)==0o600
credential=folder/'private/cloudflare.ini'
module.secure_write(credential,'dns_cloudflare_api_token = valor-apenas-de-teste\\n')
assert stat.S_IMODE(credential.stat().st_mode)==0o600
print('Configuração preservada e arquivos restritos.')`;
  const result = await exec('python3', ['-c', program, script, dir]);
  assert.match(result.stdout, /preservada/);
});

linuxTest('renovação usa usuário comum, modo não interativo e timer persistente válido', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'comanda-public-units-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const program = load + `import pwd,grp
account=pwd.getpwuid(os.getuid()) if os.getuid()!=0 else pwd.getpwnam('nobody');p=module.paths(pathlib.Path(account.pw_dir))
p['certbot']=pathlib.Path(sys.argv[3])
units=module.renewal_units(p,account.pw_name,grp.getgrgid(account.pw_gid).gr_name)
folder=pathlib.Path(sys.argv[2]);files=[]
for name,content in units.items():
 file=folder/name;file.write_text(content);files.append(str(file))
subprocess.run(['systemd-analyze','verify','--man=no',*files],check=True)
print(json.dumps(units))`;
  const result = await exec('python3', ['-c', program, script, dir, process.execPath]);
  const units = JSON.parse(result.stdout), service = units['comanda-certificado.service'];
  assert.match(service, /User=/);
  assert.ok(!service.includes('User=root'));
  assert.match(service, /"renew" "--non-interactive" "--quiet"/);
  assert.match(service, /NoNewPrivileges=yes/);
  assert.match(service, /CapabilityBoundingSet=\n/);
  assert.match(units['comanda-certificado.timer'], /Persistent=true/);
  assert.match(units['comanda-certificado.timer'], /03,15:00:00/);
  assert.ok(!service.includes('--agree-tos'));
  assert.ok(!service.includes('dns_cloudflare_api_token'));
});

linuxTest('a validação pública rejeita o certificado local e não o trata como reconhecido', { timeout: 20000 }, async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'comanda-public-trust-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const certificate = await ensureLocalTls(path.join(dir, 'tls'), { dns: ['pedidos.macburguerdojoaquim.com.br'], ips: ['127.0.0.1'] });
  const program = load + `p={'chain':pathlib.Path(sys.argv[2]),'key':pathlib.Path(sys.argv[3]),'certificate':pathlib.Path(sys.argv[2]),'trust_bundle':pathlib.Path('/etc/ssl/certs/ca-certificates.crt')}
try:
 module.verify_public_certificate(p)
except subprocess.CalledProcessError:
 print('Autoridade local recusada pela validação pública.')
else:
 raise AssertionError('Certificado local aceito incorretamente')`;
  const result = await exec('python3', ['-c', program, script, certificate.cert, certificate.key]);
  assert.match(result.stdout, /recusada/);
});

linuxTest('renovação não inclui tokens, senhas nem aceite automático de novos termos', async () => {
  const program = load + `p=module.paths(pathlib.Path('/home/felipe'))
args=module.certbot_arguments(p)
assert '--config-dir' in args and '--work-dir' in args and '--logs-dir' in args
assert not any('api_token' in arg for arg in args)
print(json.dumps(args))`;
  const result = await exec('python3', ['-c', program, script]);
  assert.ok(!result.stdout.includes('--agree-tos'));
  assert.ok(!result.stdout.includes('--email'));
});

linuxTest('preparação só troca o TLS após validar o certificado e deixa o aceite dos termos para o usuário', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'comanda-public-prepare-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const program = load + `import builtins
home=pathlib.Path(sys.argv[2]);p=module.paths(home)
p['config'].parent.mkdir(parents=True)
original='COMANDA_LOCAL_HOSTS="'+module.DOMAIN+'"\\nCOMANDA_TLS_KEY="/certificado/anterior.key"\\nCOMANDA_TLS_CERT="/certificado/anterior.crt"\\nCOMANDA_LOCAL_TLS_DIR="/certificado/local"\\nCOMANDA_CA_CERT="/certificado/ca.crt"\\nCOMANDA_SMTP_PASSWORD="preservar-valor"\\n'
p['config'].write_text(original)
p['certbot'].parent.mkdir(parents=True);p['certbot'].touch()
module.sys.stdin=type('Terminal',(),{'isatty':lambda self:True})()
secret='cfut_exemplo_so_para_o_teste_123456789'
module.getpass.getpass=lambda prompt:secret
builtins.input=lambda prompt:'teste@example.test'
calls=[]
def run(command,**options):
 calls.append(command)
 assert command[1]=='certonly'
 assert '--agree-tos' not in command and '--non-interactive' not in command
 assert secret not in ' '.join(command)
 assert '--dns-cloudflare' in command
 assert command[command.index('-d')+1]==module.DOMAIN
module.subprocess.run=run
def reject(p):raise ValueError('Certificado não validado')
module.verify_public_certificate=reject
try:module.prepare(home)
except ValueError:pass
else:raise AssertionError('Validação recusada foi ignorada')
assert p['config'].read_text()==original
module.verify_public_certificate=lambda p:None
module.prepare(home)
settings=module.read_settings(p['config'])
assert settings['COMANDA_TLS_KEY']==str(p['key'])
assert settings['COMANDA_TLS_CERT']==str(p['chain'])
assert settings['COMANDA_LOCAL_TLS_DIR']=='' and settings['COMANDA_CA_CERT']==''
assert settings['COMANDA_SMTP_PASSWORD']=='preservar-valor'
assert json.loads(p['backup'].read_text())['COMANDA_TLS_KEY']=='/certificado/anterior.key'
assert stat.S_IMODE(p['config'].stat().st_mode)==0o600
assert stat.S_IMODE(p['credentials'].stat().st_mode)==0o600
assert len(calls)==2
print('Troca protegida por validação; outras opções preservadas.')`;
  const result = await exec('python3', ['-c', program, script, dir]);
  assert.match(result.stdout, /Troca protegida/);
  assert.ok(!result.stdout.includes('cfut_exemplo_so_para_o_teste_123456789'));
});
