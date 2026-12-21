import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { requestAccess } from '../backend/http/request-access.mjs';
import { httpFixture, password } from './http-fixture.mjs';

const host = 'pedidos.macburguerdojoaquim.com.br';
const env = { COMANDA_TUNNEL_HOST: host };
const req = (ip, headers) => ({ socket: { remoteAddress: ip, encrypted: false }, headers });
const headers = { host, 'cf-connecting-ip': '203.0.113.10', 'x-forwarded-proto': 'https' };

test('Tunnel aceita somente origem local e IP único da Cloudflare', () => {
  assert.deepEqual(requestAccess(req('127.0.0.1', headers), env, {}),
    { allowed: true, secure: true, local: false, ip: '203.0.113.10', origin: 'https://' + host });
  for (const variant of [
    req('192.168.1.20', headers),
    req('127.0.0.1', { ...headers, 'cf-connecting-ip': '203.0.113.10, 1.2.3.4' }),
    req('127.0.0.1', { ...headers, 'cf-connecting-ip': 'unknown' }),
    req('127.0.0.1', { ...headers, 'x-forwarded-proto': 'http' }),
    req('127.0.0.1', { ...headers, forwarded: 'for=1.2.3.4' }),
    req('127.0.0.1', { ...headers, host: 'other.example.com' }),
  ]) assert.equal(requestAccess(variant, env, {}).allowed, false);
  assert.equal(requestAccess(req('127.0.0.1', { ...headers, 'x-forwarded-for': '1.2.3.4' }), env, {}).ip,
    '203.0.113.10');
});

test('Tunnel usa HTTPS público para cookies, origem e CSRF; setup permanece local', async (t) => {
  const f = await httpFixture(t, { COMANDA_TUNNEL_HOST: host });
  const browser = f.actor();
  const proxy = { Host: host, 'CF-Connecting-IP': '203.0.113.10', 'X-Forwarded-Proto': 'https' };
  async function raw(route, method, payload, actor, extra = {}) {
    const target = new URL(f.url + route);
    const data = payload === undefined ? null : JSON.stringify(payload);
    return new Promise((resolve, reject) => {
      const request = http.request(target, { method, headers: {
        ...(actor.cookie ? { Cookie: actor.cookie } : {}),
        ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}),
        ...(actor.csrf ? { 'X-CSRF-Token': actor.csrf } : {}),
        ...extra,
      } }, (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => {
          for (const value of response.headers['set-cookie'] || []) {
            const [pair] = value.split(';'); const i = pair.indexOf('=');
            actor.cookies.set(pair.slice(0, i), pair.slice(i + 1));
          }
          const json = JSON.parse(Buffer.concat(chunks).toString());
          if (json.csrf_token) actor.csrf = json.csrf_token;
          resolve({ status: response.statusCode, headers: response.headers, json });
        });
      });
      request.on('error', reject);
      request.end(data);
    });
  }
  assert.equal((await raw('/session', 'GET', undefined, browser, { Host: host })).status, 403);
  const session = await raw('/session', 'GET', undefined, browser, proxy);
  assert.equal(session.status, 200);
  assert.equal(session.headers['x-frame-options'], 'DENY');
  assert.equal(session.headers['strict-transport-security'], 'max-age=31536000');
  assert.ok(session.headers['set-cookie'].every((value) => value.includes('; Secure')));
  assert.equal((await raw('/setup', 'POST', { name: 'Admin', login: 'admin', password,
    email: 'admin@example.com' }, browser, { ...proxy, Origin: 'https://' + host })).status, 403);
  const admin = f.actor();
  await f.json('/setup', 'POST', { name: 'Admin', login: 'admin', password,
    email: 'admin@example.com' }, admin);
  const dbSetup = new DatabaseSync(path.join(f.data, 'comanda.sqlite'));
  try {
    const hash = dbSetup.prepare('SELECT password FROM users WHERE login=?').get('admin').password;
    dbSetup.prepare('INSERT INTO users(name,login,password,role,must_change,password_changed) VALUES(?,?,?,?,0,1)')
      .run('Atendente', 'staff', hash, 'staff');
  } finally { dbSetup.close(); }
  assert.equal((await raw('/login', 'POST', { login: 'admin', password }, browser,
    { ...proxy, Origin: 'http://' + host })).status, 403);
  assert.equal((await raw('/login', 'POST', { login: 'staff', password }, browser,
    { ...proxy, Origin: 'https://' + host })).status, 200);
  assert.equal((await raw('/logout', 'POST', {}, admin, { ...proxy, Origin: 'https://' + host,
    'X-CSRF-Token': 'wrong' })).status, 403);
  for (const [login, ip, spoofed] of [
    ['inexistente-a', '203.0.113.10', '1.2.3.4'],
    ['inexistente-b', '203.0.113.10', '5.6.7.8'],
    ['inexistente-c', '203.0.113.11', '1.2.3.4'],
  ]) assert.equal((await raw('/login', 'POST', { login, password }, browser,
    { ...proxy, 'CF-Connecting-IP': ip, 'X-Forwarded-For': spoofed,
      Origin: 'https://' + host })).status, 401);
  const db = f.trackDb(new DatabaseSync(path.join(f.data, 'comanda.sqlite'), { readOnly: true }));
  const limits = db.prepare("SELECT COUNT(*) AS n FROM login_limits WHERE key LIKE 'ip:%'").get();
  assert.equal(limits.n, 2);
  const events = db.prepare("SELECT ip FROM security_events WHERE event='login_failed' ORDER BY id DESC LIMIT 3").all();
  assert.deepEqual(events.map((event) => event.ip), ['203.0.113.11', '203.0.113.10', '203.0.113.10']);
});
