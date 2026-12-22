import { createOrderEvents } from './backend/http/order-events.mjs';
import { cutoff, naturalDay } from './backend/domain/business-day.mjs';
import { securityRoutes } from './backend/http/security-routes.mjs';
import { publicUser } from './backend/application/auth.mjs';
import { rememberedLoginSeconds } from './backend/application/account-security.mjs';
import { ensureLocalTls } from './backend/infrastructure/local-tls.mjs';
import { listenerOptions } from './backend/infrastructure/listener.mjs';
import { readTlsContext } from './backend/infrastructure/tls-context.mjs';
import { hostname } from './backend/domain/hostname.mjs';
import { resourceRoutes, reportQuery } from './backend/http/resource-routes.mjs';
import { printAgentRoutes } from './backend/http/print-agent-routes.mjs';
import { requestAccess } from './backend/http/request-access.mjs';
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
import { startWindowsPrinting } from './backend/infrastructure/windows-printing.mjs';

process.umask(0o077);
const configFile = process.env.COMANDA_CONFIG_FILE || path.join(os.homedir(), '.config/comanda-loja.env');
if (existsSync(configFile)) process.loadEnvFile(configFile);
const root = path.dirname(fileURLToPath(import.meta.url));
const windowsData = path.join(process.env.ProgramData || 'C:/ProgramData', 'ComandaLoja', 'dados');
const data = path.resolve(process.env.COMANDA_DATA ||
  (process.platform === 'win32' && existsSync(path.join(windowsData, 'comanda.sqlite')) ? windowsData : path.join(root, 'dados')));
mkdirSync(data, { recursive: true });
const store = openStore(path.join(data, 'comanda.sqlite'));
const printAgentSecret = process.env.COMANDA_PRINT_AGENT_TOKEN?.trim() || '';
check(!printAgentSecret || /^[a-f0-9]{64}$/i.test(printAgentSecret),
  'COMANDA_PRINT_AGENT_TOKEN deve conter 64 caracteres hexadecimais.');
const orderEvents = createOrderEvents(store);
const port = Number(process.env.PORT || 3180);
const tunnelHost = process.env.COMANDA_TUNNEL_HOST ? hostname(process.env.COMANDA_TUNNEL_HOST) : '';
check(!tunnelHost || (process.env.COMANDA_HOST === '127.0.0.1' && !process.env.COMANDA_TLS_KEY && !process.env.COMANDA_TLS_CERT),
  'O Tunnel exige origem HTTP vinculada a 127.0.0.1.');
check(!tunnelHost || !process.env.COMANDA_PUBLIC_HOST, 'Não combine Tunnel e HTTPS público direto.');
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
function networkAllowed(req) {
  return requestAccess(req).allowed;
}
async function body(req, access = requestAccess(req)) {
  check(
    req.headers['content-type']?.split(';')[0] === 'application/json',
    'Formato de solicitação inválido.',
    415,
  );
  if (req.headers.origin)
    check(
      req.headers.origin === access.origin ||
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
  // Bloqueia enquadramento também em navegadores que não aplicam frame-ancestors.
  res.setHeader('X-Frame-Options', 'DENY');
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
    const access = requestAccess(req);
    check(access.allowed, 'Acesso não autorizado.', 403);
    const url = new URL(req.url, 'http://localhost');
    // Evita interpretações diferentes de parâmetros repetidos entre camadas.
    const queryKeys = new Set();
    for (const key of url.searchParams.keys()) {
      check(!queryKeys.has(key), 'Parâmetro repetido.', 400);
      queryKeys.add(key);
    }
    if (req.method === 'GET' && !url.pathname.startsWith('/api/')) {
      const a =
        staticFile(url.pathname === '/' ? '/index.html' : url.pathname) ||
        (!path.extname(url.pathname) ? staticFile('/index.html') : null);
      check(a, 'Interface indisponível. Execute npm run build.', 404);
      // Só os arquivos com hash do build podem ser reutilizados indefinidamente.
      if (/^\/assets\/[\w-]+-[\w-]{8,}\.(?:js|css|webp|svg|png|woff2)$/.test(url.pathname)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else if (a.type === 'image/svg+xml') {
        res.setHeader('Cache-Control', 'public, max-age=3600');
      }
      res.writeHead(200, { 'Content-Type': a.type });
      res.end(a.bytes);
      return;
    }
    const local = access.local;
    check(access.secure || local, 'Use o endereço HTTPS da loja para acessar pelo celular.', 426);
    if (await printAgentRoutes({ req, url, jobs: store.printing, secret: printAgentSecret,
      body: (request) => body(request, access), json })) return;
    const cookies = Object.fromEntries((req.headers.cookie || '').split(';').map((part) => {
      const index = part.indexOf('='); return [part.slice(0, index).trim(), part.slice(index + 1)];
    }));
    const token = cookies[cookie] || '';
    const u = /^[a-f0-9]{64}$/.test(token) ? store.session(token) : null;
    const device = /^[a-f0-9]{64}$/.test(cookies.comanda_device || '') ? cookies.comanda_device : randomBytes(32).toString('hex');
    const context = { ip: access.ip, agent: req.headers['user-agent'], device,
      origin: process.env.COMANDA_DEV === '1' ? 'http://localhost:3181' :
        access.origin };
    const appendCookie = (value) => {
      const previous = res.getHeader('Set-Cookie');
      res.setHeader('Set-Cookie', [...(Array.isArray(previous) ? previous : previous ? [previous] : []), value]);
    };
    const cookieValue = (name, value, age, path = '/') => name + '=' + value + '; Path=' + path + '; HttpOnly; SameSite=Strict; Max-Age=' + age + (access.secure ? '; Secure' : '');
    if (device !== cookies.comanda_device) appendCookie(cookieValue('comanda_device', device, 31536000));
    if (access.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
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
      const d = await body(req, access);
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
    const requestBody = (request) => body(request, access);
    if (await securityRoutes({ req, url, user: u, store, context, body: requestBody, json, authenticate, clearCookie })) return;
    if (req.method === 'POST' && url.pathname === '/api/logout') {
      await requestBody(req); store.logout(token, context); clearCookie(); return json(200, {});
    }
    store.account.access(u);
    if (req.method === 'GET' && url.pathname === '/api/orders/events') {
      check(req.headers['sec-fetch-site'] !== 'cross-site', 'Origem inválida.', 403);
      return orderEvents.connect(res, u);
    }
    if (await resourceRoutes({ req, url, user: u, store, body: requestBody, json, context })) return;
    if (req.method === 'GET' && url.pathname === '/api/state') return json(200, store.state(u));
    if (req.method === 'GET' && url.pathname === '/api/order')
      return json(200, store.detail(Number(url.searchParams.get('id')), u));
    if (req.method === 'GET' && url.pathname === '/api/report')
      return json(200, store.report(u, reportQuery(url)));
    if (req.method === 'POST' && url.pathname === '/api/action') {
      const d = await requestBody(req);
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
// Atualiza o painel na virada mesmo sem vendas ou consultas HTTP.
let rollover;
function scheduleRollover() {
  const now = Date.now();
  rollover = setTimeout(() => {
    try { store.tick(); }
    catch (error) { console.error('Virada do movimento:', error.message); }
    scheduleRollover();
  }, cutoff(naturalDay(now)) - now);
}
scheduleRollover();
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
const stopPrinting = startWindowsPrinting(store.printing, {
  disabled: process.env.COMANDA_DEV === '1' || !!printAgentSecret,
});
server.listen(listener, () => console.log('Comanda disponível na porta ' + server.address().port));
function stop() {
  stopPrinting();
  clearInterval(maintenance);
  clearTimeout(rollover);
  orderEvents.close();
  certificateServer?.close();
  server.close(() => {
    process.exit(0);
  });
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
