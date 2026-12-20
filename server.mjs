import { securityRoutes } from './backend/http/security-routes.mjs';
import { publicUser } from './backend/application/auth.mjs';
import { rememberedLoginSeconds } from './backend/application/account-security.mjs';
import { ensureLocalTls } from './backend/infrastructure/local-tls.mjs';
import { listenerOptions } from './backend/infrastructure/listener.mjs';
import { readTlsContext } from './backend/infrastructure/tls-context.mjs';
import { hostname } from './backend/domain/hostname.mjs';
import { resourceRoutes, reportQuery } from './backend/http/resource-routes.mjs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { mkdir, readdir, rename, rm, stat, copyFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { backup } from 'node:sqlite';
import { openStore, Problem, check } from './store.mjs';

process.umask(0o077);
const configFile = path.join(os.homedir(), '.config/comanda-loja.env');
if (existsSync(configFile)) process.loadEnvFile(configFile);
const root = path.dirname(fileURLToPath(import.meta.url));
const data = path.resolve(process.env.COMANDA_DATA || path.join(root, 'dados'));
mkdirSync(data, { recursive: true });
const store = openStore(path.join(data, 'comanda.sqlite'));
const port = Number(process.env.PORT || 3180);
const bind = process.env.COMANDA_HOST || '0.0.0.0';
const siteHost = process.env.COMANDA_HTTPS_DOMAIN ? hostname(process.env.COMANDA_HTTPS_DOMAIN) : '';
const cookie = 'comanda_session';
const webRoot = path.join(root, 'dist');
function staticFile(pathname) {
  const file = path.resolve(webRoot, '.' + pathname);
  if (!file.startsWith(webRoot + path.sep)) return null;
  if (!existsSync(file)) return null;
  const extension = path.extname(file);
  const types = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.png': 'image/png',
    '.woff2': 'font/woff2',
  };
  if (!types[extension]) return null;
  return { bytes: readFileSync(file), type: types[extension] };
}
const localAddress = (ip) => ip === '127.0.0.1' || ip === '::1';
const ipv4Number = (ip) => ip.split('.').reduce((n, b) => ((n << 8) | Number(b)) >>> 0, 0);
function networkAllowed(req) {
  const ip = req.socket.remoteAddress?.replace(/^::ffff:/, '');
  const nets = Object.values(os.networkInterfaces())
    .flat()
    .filter(
      (n) => n.family === 'IPv4' && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address),
    );
  const names = [
    'localhost',
    '127.0.0.1',
    '[::1]',
    os.hostname().toLowerCase(),
    os.hostname().toLowerCase() + '.local',
    ...nets.map((n) => n.address),
  ];
  const host = (req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
  const localHosts = (process.env.COMANDA_LOCAL_HOSTS || '').split(',').map((name) => name.trim().toLowerCase()).filter(Boolean);
  names.push(...localHosts);
  const directlyConnected = nets.some(
    (n) => (ipv4Number(ip) & ipv4Number(n.netmask)) === (ipv4Number(n.address) & ipv4Number(n.netmask)),
  );
  const publicAccess =
    process.env.COMANDA_PUBLIC_HOST &&
    host === process.env.COMANDA_PUBLIC_HOST.toLowerCase() &&
    req.socket.encrypted;
  return (
    (publicAccess || (names.includes(host) && (localAddress(ip) || directlyConnected))) &&
    !req.headers.forwarded &&
    !req.headers['x-forwarded-for']
  );
}
async function body(req) {
  check(
    req.headers['content-type']?.split(';')[0] === 'application/json',
    'Formato de solicitação inválido.',
    415,
  );
  if (req.headers.origin)
    check(
      req.headers.origin === (req.socket.encrypted ? 'https://' : 'http://') + req.headers.host ||
        (process.env.COMANDA_DEV === '1' &&
          ['http://localhost:3181', 'http://127.0.0.1:3181'].includes(req.headers.origin)),
      'Origem inválida.',
      403,
    );
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    check(size <= 65536, 'Solicitação muito grande.', 413);
    chunks.push(chunk);
  }
  let obj;
  try {
    obj = JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    throw new Problem('Dados inválidos.');
  }
  check(obj && typeof obj === 'object' && !Array.isArray(obj), 'Dados inválidos.');
  return obj;
}
const handleRequest = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
  const json = (status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  };
  try {
    check(networkAllowed(req), 'Acesso disponível apenas na rede da loja.', 403);
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && !url.pathname.startsWith('/api/')) {
      const a =
        staticFile(url.pathname === '/' ? '/index.html' : url.pathname) ||
        (!path.extname(url.pathname) ? staticFile('/index.html') : null);
      check(a, 'Interface indisponível. Execute npm run build.', 404);
      res.writeHead(200, { 'Content-Type': a.type });
      res.end(a.bytes);
      return;
    }
    const local = localAddress(req.socket.remoteAddress?.replace(/^::ffff:/, ''));
    check(req.socket.encrypted || local, 'Use o endereço HTTPS da loja para acessar pelo celular.', 426);
    const cookies = Object.fromEntries((req.headers.cookie || '').split(';').map((part) => {
      const index = part.indexOf('='); return [part.slice(0, index).trim(), part.slice(index + 1)];
    }));
    const token = cookies[cookie] || '';
    const u = /^[a-f0-9]{64}$/.test(token) ? store.session(token) : null;
    const device = /^[a-f0-9]{64}$/.test(cookies.comanda_device || '') ? cookies.comanda_device : randomBytes(32).toString('hex');
    const context = { ip: req.socket.remoteAddress?.replace(/^::ffff:/, ''), agent: req.headers['user-agent'], device,
      origin: process.env.COMANDA_DEV === '1' ? 'http://localhost:3181' :
        (req.socket.encrypted ? 'https://' : 'http://') + req.headers.host };
    const appendCookie = (value) => {
      const previous = res.getHeader('Set-Cookie');
      res.setHeader('Set-Cookie', [...(Array.isArray(previous) ? previous : previous ? [previous] : []), value]);
    };
    const cookieValue = (name, value, age, path = '/') => name + '=' + value + '; Path=' + path + '; HttpOnly; SameSite=Strict; Max-Age=' + age + (req.socket.encrypted ? '; Secure' : '');
    if (device !== cookies.comanda_device) appendCookie(cookieValue('comanda_device', device, 31536000));
    if (req.socket.encrypted) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    const clearCookie = () => appendCookie(cookieValue(cookie, '', 0));
    const authenticate = (result) => {
      const { token: raw, browserToken, resetLoginToken, resetLoginConsumed, ...payload } = result;
      if (raw) appendCookie(cookieValue(cookie, raw, 12 * 3600));
      if (browserToken) appendCookie(cookieValue('comanda_mfa', browserToken, rememberedLoginSeconds, '/api/login'));
      if (resetLoginToken) appendCookie(cookieValue('comanda_reset_login', resetLoginToken, rememberedLoginSeconds, '/api/login'));
      if (resetLoginConsumed) appendCookie(cookieValue('comanda_reset_login', '', 0, '/api/login'));
      json(200, { ...payload, ...(raw ? { csrf_token: store.account.csrf(raw) } : {}) });
    };
    if (req.method === 'GET' && url.pathname === '/api/session')
      return json(200, { user: u ? publicUser(u) : null,
        setup: !store.initialized(), local, ...(u ? { expires: u.sessionExpires, idle_expires: u.idleExpires } : {}), ...(u ? { csrf_token: store.account.csrf(token) } : {}) });
    if (req.method === 'POST' && ['/api/setup', '/api/login', '/api/login/mfa', '/api/recovery', '/api/recovery/validate', '/api/recovery/reset'].includes(url.pathname)) {
      check(req.headers['sec-fetch-site'] !== 'cross-site', 'Origem inválida.', 403);
      const d = await body(req);
      if (url.pathname === '/api/setup') {
        check(local, 'Crie a conta pelo localhost no computador da loja.', 403);
        const user = await store.setup(d, context);
        return authenticate({ user, token: store.issue(user.id, context, true) });
      }
      if (url.pathname === '/api/login') return authenticate(await store.account.login(d, context, cookies.comanda_mfa, cookies.comanda_reset_login));
      if (url.pathname === '/api/login/mfa') return authenticate(store.account.completeLogin(d, context));
      if (url.pathname === '/api/recovery/validate') return json(200, store.account.validatePasswordReset(d));
      if (url.pathname === '/api/recovery/reset') return authenticate(await store.account.resetPassword(d, context));
      return json(200, await store.account.requestPasswordReset(d, context));
    }
    check(u, 'Entre para continuar.', 401);
    if (!['GET', 'HEAD'].includes(req.method))
      check(store.account.equal(req.headers['x-csrf-token'], store.account.csrf(token)), 'Atualize a página e tente novamente.', 403);
    if (await securityRoutes({ req, url, user: u, store, context, body, json, authenticate, clearCookie })) return;
    if (req.method === 'POST' && url.pathname === '/api/logout') {
      await body(req); store.logout(token, context); clearCookie(); return json(200, {});
    }
    store.account.access(u);
    if (await resourceRoutes({ req, url, user: u, store, body, json, context })) return;
    if (req.method === 'GET' && url.pathname === '/api/state') return json(200, store.state(u));
    if (req.method === 'GET' && url.pathname === '/api/order')
      return json(200, store.detail(Number(url.searchParams.get('id')), u));
    if (req.method === 'GET' && url.pathname === '/api/report')
      return json(200, store.report(u, reportQuery(url)));
    if (req.method === 'POST' && url.pathname === '/api/action') {
      const d = await body(req);
      check(d.data && typeof d.data === 'object' && !Array.isArray(d.data), 'Dados inválidos.');
      return json(200, await store.mutate(u, d.key, d.action, d.data, context));
    }
    throw new Problem('Página não encontrada.', 404);
  } catch (e) {
    if (!(e instanceof Problem)) console.error(e);
    json(
      e.status || 500,
      e instanceof Problem
        ? { error: e.message, ...(e.code ? { code: e.code } : {}) }
        : { error: 'Falha ao concluir. Confira a conexão e tente novamente.' },
    );
  }
};
if (process.env.COMANDA_LOCAL_TLS_DIR) await ensureLocalTls(process.env.COMANDA_LOCAL_TLS_DIR);
const tlsKey = process.env.COMANDA_TLS_KEY,
  tlsCert = process.env.COMANDA_TLS_CERT;
check(Boolean(tlsKey) === Boolean(tlsCert), 'Configure chave e certificado HTTPS juntos.');
let tlsContext = tlsKey ? readTlsContext(tlsKey, tlsCert) : null;
const server = tlsKey
  ? https.createServer(tlsContext, handleRequest)
  : http.createServer(handleRequest);
let certificateServer;
if (tlsKey && process.env.COMANDA_CA_CERT) {
  certificateServer = http.createServer((req, res) => {
    if (!networkAllowed(req)) { res.writeHead(403); res.end('Acesso apenas na rede da loja.'); return; }
    if (req.url === '/certificado.crt') {
      res.writeHead(200, { 'Content-Type': 'application/x-x509-ca-cert', 'Cache-Control': 'no-store',
        'Content-Disposition': 'attachment; filename="comanda-loja.crt"' });
      res.end(readFileSync(process.env.COMANDA_CA_CERT));
    } else if (req.url === '/') {
      const actualPort = server.address()?.port || port;
      const address = siteHost ? 'https://' + siteHost + (actualPort === 443 ? '' : ':' + actualPort) : '';
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" });
      res.end('<!doctype html><html lang="pt-BR"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Certificado Comanda</title><body><h1>Conectar à loja com segurança</h1><p>Baixe e instale o certificado público da loja como autoridade certificadora confiável.</p>' +
        (address ? '<p>Endereço do sistema: <a href="' + address + '">' + address + '</a></p>' : '<p>Depois abra o endereço HTTPS do Comanda na porta ' + actualPort + '.</p>') +
        '<p><a href="/certificado.crt">Baixar certificado público da loja</a></p><p>Esta página não recebe senhas nem acessa os dados da loja.</p></body></html>');
    } else { res.writeHead(404); res.end('Página indisponível.'); }
  });
  certificateServer.listen(Number(process.env.COMANDA_HTTP_CERT_PORT || 3183), bind);
}
const localBackups = path.join(data, 'backups');
let backingUp = false;
const remote = process.env.COMANDA_BACKUP_DIR && path.resolve(process.env.COMANDA_BACKUP_DIR);
async function retain(dir) {
  const files = (await readdir(dir))
    .filter((n) => /^comanda-\d{4}-\d\d-\d\dT\d\d\.sqlite$/.test(n))
    .sort()
    .reverse();
  const days = new Set();
  for (const [index, name] of files.entries()) {
    const day = name.slice(8, 18);
    const keep = index < 24 || (!days.has(day) && days.size < 30);
    if (!keep) await rm(path.join(dir, name));
    days.add(day);
  }
}
async function snapshots() {
  if (backingUp || !store.initialized()) return;
  backingUp = true;
  try {
    await mkdir(localBackups, { recursive: true });
    const name = 'comanda-' + new Date().toISOString().slice(0, 13) + '.sqlite';
    const dest = path.join(localBackups, name);
    if (!existsSync(dest)) {
      const temp = dest + '.' + randomBytes(4).toString('hex') + '.tmp';
      try {
        await backup(store.db, temp);
        await rename(temp, dest);
      } finally {
        await rm(temp, { force: true });
      }
      await retain(localBackups);
    }
    if (remote && remote !== localBackups) {
      check((await stat(remote)).isDirectory(), 'Destino de backup indisponível.');
      const copy = path.join(remote, name);
      if (!existsSync(copy)) {
        await copyFile(dest, copy + '.tmp');
        await rename(copy + '.tmp', copy);
        await retain(remote);
      }
    }
  } catch (e) {
    console.error('Backup:', e.message);
  } finally {
    backingUp = false;
  }
}
let refreshingTls = false;
const maintenance = setInterval(() => {
  if (tlsKey && !refreshingTls) {
    refreshingTls = true;
    Promise.resolve().then(async () => {
      if (process.env.COMANDA_LOCAL_TLS_DIR) await ensureLocalTls(process.env.COMANDA_LOCAL_TLS_DIR);
      const next = readTlsContext(tlsKey, tlsCert);
      if (next.signature !== tlsContext.signature) { server.setSecureContext(next); tlsContext = next; }
    }).catch((error) => console.error('Certificado:', error.message)).finally(() => { refreshingTls = false; });
  }
  try {
    store.tick();
    store.account.cleanup();
  } catch (e) {
    console.error('Fechamento:', e.message);
  }
  void snapshots();
}, 15000);
const listener = listenerOptions(port, bind);
if (listener.fd) check(tlsKey, 'O socket de produção exige certificado HTTPS.');
server.listen(listener, () => console.log('Comanda disponível na porta ' + server.address().port));
function stop() {
  clearInterval(maintenance);
  certificateServer?.close();
  server.close(() => {
    process.exit(0);
  });
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
