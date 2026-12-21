import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import * as OTPAuth from 'otpauth';
export const password = 'uma-frase-pessoal-de-teste';
export const temporary = 'acesso-temporario-de-teste';
export async function httpFixture(t, environment = {}) {
  const data = await mkdtemp(path.join(tmpdir(), 'comanda-http-'));
  const databases = [];
  const child = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], {
    env: { ...process.env, COMANDA_HOST: '127.0.0.1', COMANDA_DATA: data, COMANDA_BACKUP_DIR: '',
      COMANDA_CONFIG_FILE: path.join(data, 'test.env'),
      COMANDA_TLS_KEY: '', COMANDA_TLS_CERT: '', COMANDA_CA_CERT: '', COMANDA_LOCAL_TLS_DIR: '', PORT: '0', ...environment },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let errors = ''; child.stderr.on('data', (chunk) => { errors += chunk; });
  t.after(async () => {
    for (const db of databases) db.close();
    if (child.exitCode === null && child.signalCode === null) { const done = once(child, 'exit'); child.kill(); await done; }
    await rm(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    assert.ok(!/TypeError|SQLITE_ERROR|ReferenceError/.test(errors), errors);
  });
  const [ready] = await once(child.stdout, 'data');
  const url = 'http://127.0.0.1:' + String(ready).match(/porta (\d+)/)[1] + '/api';
  const actor = () => ({ cookies: new Map(), csrf: '', get cookie() { return [...this.cookies].map(([k, v]) => k + '=' + v).join('; '); } });
  async function request(route, method = 'GET', payload, session = actor(), extra = {}) {
    const response = await fetch(url + route, { method,
      headers: { cookie: session.cookie, ...(payload ? { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() } : {}),
        ...(session.csrf ? { 'X-CSRF-Token': session.csrf } : {}), ...extra },
      ...(payload ? { body: JSON.stringify(payload) } : {}) });
    for (const value of response.headers.getSetCookie()) {
      const first = value.split(';')[0], i = first.indexOf('='); session.cookies.set(first.slice(0, i), first.slice(i + 1));
    }
    const result = await response.clone().json();
    if (result.csrf_token) session.csrf = result.csrf_token;
    return response;
  }
  const json = async (...args) => {
    const response = await request(...args); const result = await response.json(); assert.equal(response.status, 200, JSON.stringify(result)); return result;
  };
  async function setup() {
    const admin = actor();
    await json('/setup', 'POST', { name: 'Admin', login: 'admin', password, email: 'admin@example.com' }, admin);
    // O cenário de autenticação TOTP cobre uma conta legada sem email.
    const legacy = new DatabaseSync(path.join(data, 'comanda.sqlite'));
    legacy.prepare('UPDATE users SET email=NULL WHERE id=1').run();
    legacy.close();
    assert.equal((await request('/state', 'GET', undefined, admin)).status, 403);
    const enrollment = await json('/security/mfa/enrollment', 'POST', {}, admin);
    const code = new OTPAuth.TOTP({ secret: enrollment.secret }).generate();
    const confirmed = await json('/security/mfa/confirm', 'POST', { enrollment: enrollment.enrollment, code }, admin);
    admin.codes = confirmed.recovery_codes;
    return admin;
  }
  async function signIn(login, credential = temporary) {
    const staff = actor();
    await json('/login', 'POST', { login, password: credential }, staff);
    const session = await json('/session', 'GET', undefined, staff);
    if (session.user.must_change_password) await json('/security/password', 'POST', { currentPassword: credential, newPassword: password }, staff);
    return staff;
  }
  return { request, json, actor, setup, signIn, url, data, trackDb: (db) => { databases.push(db); return db; } };
}
