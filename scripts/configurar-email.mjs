import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { parseEnv } from 'node:util';
import nodemailer from 'nodemailer';

process.umask(0o077);

const emailFlag = process.argv.indexOf('--email');
const email = emailFlag >= 0 ? process.argv[emailFlag + 1]?.trim().toLowerCase() : '';
if (process.argv.includes('--help')) {
  console.log('Uso: node scripts/configurar-email.mjs --email endereco@gmail.com');
  process.exit(0);
}
if (process.argv.length !== 4 || emailFlag !== 2 || !/^[a-z0-9.+_-]+@gmail\.com$/.test(email)) {
  console.error('Informe o endereço Gmail que enviará os códigos com --email.');
  process.exit(1);
}

async function hiddenPassword() {
  if (!process.stdin.isTTY || !process.stdout.isTTY || !process.stdin.setRawMode)
    throw Error('Execute este comando em um terminal interativo.');
  process.stdout.write('Senha de app do Gmail (entrada oculta): ');
  readline.emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  return new Promise((resolve, reject) => {
    let value = '';
    const finish = (error) => {
      process.stdin.off('keypress', onKey);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write('\n');
      if (error) reject(error);
      else resolve(value.replace(/\s/g, ''));
    };
    const onKey = (text, key) => {
      if (key?.ctrl && key.name === 'c') return finish(Error('Configuração cancelada.'));
      if (key?.name === 'return' || key?.name === 'enter') return finish();
      if (key?.name === 'backspace') { value = value.slice(0, -1); return; }
      if (text && !key?.ctrl && !key?.meta && /^[a-zA-Z0-9 ]+$/.test(text)) value += text;
    };
    process.stdin.on('keypress', onKey);
  });
}

function restrictWindowsFile(file) {
  const identity = execFileSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8' });
  const sid = identity.match(/S-\d+(?:-\d+)+/)?.[0];
  if (!sid) throw Error('Não foi possível identificar o usuário do Windows.');
  execFileSync('icacls.exe', [file, '/grant', `*${sid}:F`], { stdio: 'ignore' });
  execFileSync('icacls.exe', [file, '/inheritance:r'], { stdio: 'ignore' });
}

async function saveSettings(config, settings) {
  await mkdir(path.dirname(config), { recursive: true, mode: 0o700 });
  let original = '';
  try { original = await readFile(config, 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const keys = new Set(Object.keys(settings));
  const lines = original.split(/\r?\n/).filter((line) => {
    const key = line.match(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=/)?.[1];
    return !keys.has(key);
  });
  while (lines.at(-1) === '') lines.pop();
  lines.push(...Object.entries(settings).map(([key, value]) => `${key}=${JSON.stringify(value)}`));
  const temporary = `${config}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${lines.join('\n')}\n`, { flag: 'wx', mode: 0o600 });
    if (process.platform === 'win32') restrictWindowsFile(temporary);
    await rename(temporary, config);
  } finally {
    await rm(temporary, { force: true });
  }
  const saved = parseEnv(await readFile(config, 'utf8'));
  if (Object.entries(settings).some(([key, value]) => saved[key] !== value))
    throw Error('Não foi possível conferir a configuração salva.');
}

console.log(`Configurar envio do Comanda pelo Gmail ${email}.`);
console.log('A senha de app será validada antes de salvar. Não a digite no chat.');

try {
  const password = await hiddenPassword();
  if (!/^[a-zA-Z0-9]{16}$/.test(password)) throw Error('A senha de app deve ter 16 caracteres.');
  console.log('Validando conexão TLS com o Gmail...');
  const transport = nodemailer.createTransport({
    host: 'smtp.gmail.com', port: 465, secure: true, requireTLS: true,
    auth: { user: email, pass: password },
    connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000,
    disableFileAccess: true, disableUrlAccess: true,
  });
  try { await transport.verify(); }
  finally { transport.close(); }
  const config = path.join(os.homedir(), '.config', 'comanda-loja.env');
  await saveSettings(config, {
    COMANDA_SMTP_HOST: 'smtp.gmail.com',
    COMANDA_SMTP_PORT: '465',
    COMANDA_SMTP_USER: email,
    COMANDA_SMTP_PASSWORD: password,
    COMANDA_EMAIL_FROM: email,
  });
  console.log(`Configuração salva em ${config}. Reinicie a API para carregar o envio.`);
} catch (error) {
  console.error(error.message === 'A senha de app deve ter 16 caracteres.' ||
    error.message === 'Execute este comando em um terminal interativo.' ||
    error.message === 'Configuração cancelada.' ? error.message :
    'A configuração falhou. Confira a senha de app, a rede e as permissões e tente novamente.');
  process.exitCode = 1;
}
