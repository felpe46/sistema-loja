import { resourceRoutes } from './backend/http/resource-routes.mjs';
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
const root = path.dirname(fileURLToPath(import.meta.url));
const data = path.resolve(process.env.COMANDA_DATA || path.join(root, 'dados'));
mkdirSync(data, { recursive: true });
const store = openStore(path.join(data, 'comanda.sqlite'));
const port = Number(process.env.PORT || 3180);
const bind = process.env.COMANDA_HOST || '0.0.0.0';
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
      req.headers.origin === 'http://' + req.headers.host ||
        req.headers.origin === 'https://' + req.headers.host ||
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
const signins = new Map();
function loginAttempt(ip, fn) {
  const now = Date.now(),
    record = signins.get(ip);
  if (record && record.until > now)
    check(record.attempts < 16, 'Muitas tentativas. Tente novamente em alguns minutos.', 429);
  try {
    const u = fn();
    signins.delete(ip);
    return u;
  } catch (e) {
    const previous = record && record.until > now ? record : { attempts: 0, until: now + 300000 };
    previous.attempts++;
    signins.set(ip, previous);
    throw e;
  }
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
    const token =
      (req.headers.cookie || '')
        .split(';')
        .map((s) => s.trim())
        .find((s) => s.startsWith(cookie + '='))
        ?.slice(cookie.length + 1) || '';
    const u = token.length === 64 ? store.session(token) : null;
    const local = localAddress(req.socket.remoteAddress?.replace(/^::ffff:/, ''));
    if (req.method === 'GET' && url.pathname === '/api/session')
      return json(200, { user: u || null, setup: !store.initialized(), local });
    if (req.method === 'POST' && ['/api/setup', '/api/login'].includes(url.pathname)) {
      const d = await body(req);
      let user;
      if (url.pathname === '/api/setup') {
        check(local, 'Crie a conta pelo localhost no computador da loja.', 403);
        user = store.setup(d);
      } else user = loginAttempt(req.socket.remoteAddress, () => store.login(d));
      res.setHeader(
        'Set-Cookie',
        cookie +
          '=' +
          store.issue(user.id) +
          '; Path=/; HttpOnly; SameSite=Strict; Max-Age=57600' +
          (req.socket.encrypted ? '; Secure' : ''),
      );
      return json(200, { user });
    }
    check(u, 'Entre para continuar.', 401);
    if (await resourceRoutes({ req, url, user: u, store, body, json })) return;
    if (req.method === 'GET' && url.pathname === '/api/state') return json(200, store.state(u));
    if (req.method === 'GET' && url.pathname === '/api/order')
      return json(200, store.detail(Number(url.searchParams.get('id')), u));
    if (req.method === 'GET' && url.pathname === '/api/report')
      return json(200, store.report(u, url.searchParams.get('period')));
    if (req.method === 'POST' && url.pathname === '/api/action') {
      const d = await body(req);
      check(d.data && typeof d.data === 'object' && !Array.isArray(d.data), 'Dados inválidos.');
      return json(200, store.mutate(u, d.key, d.action, d.data));
    }
    if (req.method === 'POST' && url.pathname === '/api/logout') {
      await body(req);
      store.logout(token);
      res.setHeader('Set-Cookie', cookie + '=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
      return json(200, {});
    }
    throw new Problem('Página não encontrada.', 404);
  } catch (e) {
    if (!(e instanceof Problem)) console.error(e);
    json(
      e.status || 500,
      e instanceof Problem
        ? { error: e.message }
        : { error: 'Falha ao concluir. Confira a conexão e tente novamente.' },
    );
  }
};
const tlsKey = process.env.COMANDA_TLS_KEY,
  tlsCert = process.env.COMANDA_TLS_CERT;
check(Boolean(tlsKey) === Boolean(tlsCert), 'Configure chave e certificado HTTPS juntos.');
const server = tlsKey
  ? https.createServer({ key: readFileSync(tlsKey), cert: readFileSync(tlsCert) }, handleRequest)
  : http.createServer(handleRequest);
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
const maintenance = setInterval(() => {
  try {
    store.tick();
  } catch (e) {
    console.error('Fechamento:', e.message);
  }
  void snapshots();
}, 15000);
server.listen(port, bind, () => console.log('Comanda disponível na porta ' + server.address().port));
function stop() {
  clearInterval(maintenance);
  server.close(() => {
    process.exit(0);
  });
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
