import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes, scryptSync, X509Certificate } from 'node:crypto';
import * as OTPAuth from 'otpauth';
import { openStore } from '../store.mjs';
import { digest } from '../backend/infrastructure/security.mjs';
import { createAuth } from '../backend/application/auth.mjs';
import { ensureLocalTls } from '../backend/infrastructure/local-tls.mjs';
import { readFile } from 'node:fs/promises';
import { httpFixture, password, temporary } from './http-fixture.mjs';
const context = { ip: '192.168.1.10', device: 'aparelho-1', agent: 'Navegador de teste' };
async function fixture(t, policy = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'comanda-security-')), file = path.join(dir, 'db.sqlite');
  let now = Date.parse('2026-12-18T19:00:00-03:00');
  const stores = [], start = () => { const s = openStore(file, () => now, policy); stores.push(s); return s; };
  const s = start(), admin = await s.setup({ name: 'Gerência', login: 'admin', password, email: 'admin@example.com' });
  // Exercita também contas antigas que ainda precisam cadastrar seu email.
  s.db.prepare('UPDATE users SET email=NULL WHERE id=1').run();
  t.after(() => { for (const store of stores) store.db.close(); rmSync(dir, { force: true, recursive: true }); });
  const user = (token) => s.account.session(token);
  const raw = s.issue(admin.id, context, true);
  const code = (secret) => new OTPAuth.TOTP({ secret }).generate({ timestamp: now });
  function enroll(token = raw) {
    const pending = s.account.startEnrollment(user(token));
    const done = s.account.confirmEnrollment(user(token), { enrollment: pending.enrollment, code: code(pending.secret) }, context);
    return { ...done, secret: pending.secret };
  }
  return { s, dir, file, admin, raw, user, code, enroll, start, now: () => now, advance: (ms) => { now += ms; } };
}
const status = (n, code) => (e) => e.status === n && (!code || e.code === code);

test('uma redefinição durante a verificação de senha invalida o login em andamento', async () => {
  let finish;
  const current = { id: 1, name: 'Admin', login: 'admin', role: 'admin', active: 1, password: 'hash-anterior' };
  const auth = createAuth({ findLogin: () => ({ ...current }) }, {
    verify: () => new Promise((resolve) => { finish = resolve; }), needsUpgrade: () => false,
  }, Date.now, { user: () => current });
  const pending = auth.login({ login: 'admin', password });
  current.password = 'hash-substituido'; finish(true);
  await assert.rejects(() => pending, status(401));
});

test('migra hash antigo no login, força troca e rejeita senhas inadequadas', async (t) => {
  const f = await fixture(t), salt = randomBytes(16).toString('hex');
  const legacy = salt + '.' + scryptSync('senha-antiga', salt, 64).toString('hex');
  f.s.db.prepare('UPDATE users SET password=?,must_change=1 WHERE id=1').run(legacy);
  const login = await f.s.account.login({ login: 'admin', password: 'senha-antiga' }, context);
  assert.equal(login.user.must_change_password, true);
  assert.match(f.s.db.prepare('SELECT password FROM users').get().password, /^scrypt\$32768\$8\$3\$/);
  assert.throws(() => f.s.account.access(f.user(login.token)), status(403, 'PASSWORD_CHANGE_REQUIRED'));
  await assert.rejects(() => f.s.account.changePassword(f.user(login.token), { currentPassword: 'senha-antiga', newPassword: '5827041' }, context), /8 a 128 caracteres/);
  const changed = await f.s.account.changePassword(f.user(login.token), { currentPassword: 'senha-antiga', newPassword: '58270416' }, context);
  assert.equal(changed.user.must_change_password, false); assert.equal(changed.user.needs_mfa_setup, true);
  assert.equal(f.user(login.token), null); assert.equal(f.user(f.raw), null);
  assert.throws(() => f.s.account.access(f.user(changed.token)), status(403, 'MFA_SETUP_REQUIRED'));
});

test('senha temporária expira, troca preserva autoria e redefinição encerra todos os acessos', async (t) => {
  const f = await fixture(t), mfa = f.enroll();
  const staff = await f.s.mutate(f.user(mfa.token), 'cadastro-seguro-0001', 'staff', { name: 'Maria', login: 'maria', password: temporary, email: 'maria@example.com' });
  const login = await f.s.account.login({ login: 'maria', password: temporary }, context);
  const changed = await f.s.account.changePassword(f.user(login.token), { currentPassword: temporary, newPassword: password }, context);
  assert.equal(changed.user.must_change_password, false);
  const reset = await f.s.account.resetStaff(f.user(mfa.token), staff.id, { password: temporary }, context, 'redefinicao-unica-0001');
  assert.deepEqual(await f.s.account.resetStaff(f.user(mfa.token), staff.id, { password: temporary }, context, 'redefinicao-unica-0001'), reset);
  assert.equal(f.s.account.auditLog(f.admin).filter((event) => event.event === 'temporary_password_reset').length, 1);
  assert.equal(f.user(changed.token), null);
  f.advance(3600001);
  await assert.rejects(() => f.s.account.login({ login: 'maria', password: temporary }, context), status(401));
  assert.equal(f.s.db.prepare('SELECT id,name FROM users WHERE id=?').get(staff.id).name, 'Maria');
});

test('funcionário com autenticador legado entra e confirma a identidade somente com senha', async (t) => {
  const f = await fixture(t), enrolled = f.enroll();
  const staff = await f.s.mutate(f.user(enrolled.token), 'cadastro-sem-codigo-0001', 'staff',
    { name: 'Maria', login: 'maria', password: temporary, email: 'maria@example.com' });
  const secret = f.s.db.prepare('SELECT totp_secret FROM users WHERE id=1').get().totp_secret;
  f.s.db.prepare('UPDATE users SET email=NULL,totp_enabled=1,totp_secret=? WHERE id=?').run(secret, staff.id);

  const login = await f.s.account.login({ login: 'maria', password: temporary }, context);
  assert.ok(login.token);
  assert.equal(login.requires_mfa, undefined);
  assert.equal(login.user.mfa_enabled, false);
  assert.equal(login.user.needs_mfa_setup, false);
  await assert.rejects(() => f.s.account.requestEmailConfirmation(f.user(login.token), { password: temporary }, context), status(403));

  const oldChallenge = randomBytes(32).toString('hex');
  const version = f.s.db.prepare('SELECT password_changed FROM users WHERE id=?').get(staff.id).password_changed;
  f.s.db.prepare('INSERT INTO security_challenges(token,user_id,kind,secret,expires,password_version) VALUES(?,?,?,?,?,?)')
    .run(digest(oldChallenge), staff.id, 'login', null, f.now() + 300000, version);
  assert.throws(() => f.s.account.completeLogin({ challenge: oldChallenge, code: f.code(enrolled.secret) }, context), status(401));

  const changed = await f.s.account.changePassword(f.user(login.token),
    { currentPassword: temporary, newPassword: password }, context);
  assert.equal(changed.user.must_change_password, false);
  assert.equal(changed.user.mfa_enabled, false);
  const confirmed = await f.s.account.reauthenticate(f.user(changed.token), { password }, context);
  assert.ok(confirmed.token);
  assert.ok((await f.s.account.login({ login: 'maria', password }, context)).token);
  assert.equal((await f.s.account.login({ login: 'admin', password }, context)).requires_mfa, true);
});

test('bloqueio progressivo persiste reinício, isola conta e registra falhas sem credenciais', async (t) => {
  const f = await fixture(t);
  await f.s.mutate(f.admin, 'cadastro-seguro-0002', 'staff', { name: 'Maria', login: 'maria', password: temporary, email: 'maria@example.com' });
  for (let i = 0; i < 5; i++) await assert.rejects(() => f.s.account.login({ login: 'admin', password: 'senha-errada' }, context), status(401));
  const restarted = f.start();
  await assert.rejects(() => restarted.account.login({ login: 'admin', password }, { ...context, device: 'outro' }), status(429));
  const other = await restarted.account.login({ login: 'maria', password: temporary }, { ...context, device: 'outro' });
  assert.equal(other.user.id, 2);
  f.advance(30001);
  assert.equal((await restarted.account.login({ login: 'admin', password }, context)).user.id, 1);
  const events = JSON.stringify(restarted.account.auditLog(f.admin));
  assert.match(events, /login_failed/); assert.ok(!events.includes(password)); assert.ok(!events.includes('senha-errada'));
  assert.throws(() => restarted.account.auditLog(other.user), status(403));
});

test('consultas não renovam inatividade, interação renova e prazo absoluto prevalece', async (t) => {
  const f = await fixture(t, { idleAdmin: 60000, lifetime: 180000 });
  f.advance(30000);
  const cached = f.user(f.raw);
  assert.equal(f.user(f.raw).idleExpires, f.now() + 30000);
  f.s.account.account(f.user(f.raw)); f.s.account.listSessions(f.user(f.raw));
  f.advance(30001);
  assert.throws(() => f.s.account.activity(cached), status(401));
  assert.equal(f.user(f.raw), null);
  const raw = f.s.issue(1, context);
  for (let i = 0; i < 5; i++) { f.advance(30000); f.s.account.activity(f.user(raw)); }
  assert.ok(f.user(raw)); f.advance(30000); assert.equal(f.user(raw), null);
});

test('MFA exige desafio, impede repetição e guarda somente segredo cifrado e hashes de recuperação', async (t) => {
  const f = await fixture(t), enrolled = f.enroll();
  assert.equal(enrolled.recovery_codes.length, 10); assert.equal(f.user(f.raw), null);
  const db = f.s.db.prepare('SELECT totp_secret FROM users WHERE id=1').get();
  assert.ok(!db.totp_secret.includes(enrolled.secret));
  if (process.platform !== 'win32')
    assert.equal(statSync(path.join(f.dir, 'security.key')).mode & 0o777, 0o600);
  const hashes = JSON.stringify(f.s.db.prepare('SELECT hash FROM recovery_codes').all());
  for (const code of enrolled.recovery_codes) assert.ok(!hashes.includes(code.replaceAll('-', '')));
  const challenge = await f.s.account.login({ login: 'admin', password }, context);
  assert.equal(challenge.requires_mfa, true); assert.equal(challenge.token, undefined);
  assert.throws(() => f.s.account.completeLogin({ challenge: challenge.challenge, code: f.code(enrolled.secret) }, context), status(401));
  f.advance(30000);
  const second = f.s.account.completeLogin({ challenge: challenge.challenge, code: f.code(enrolled.secret) }, context);
  assert.equal(second.user.mfa_enabled, true);
  assert.throws(() => f.s.account.completeLogin({ challenge: challenge.challenge, code: f.code(enrolled.secret) }, context), status(401));
  const challenge2 = await f.s.account.login({ login: 'admin', password }, context);
  f.s.account.completeLogin({ challenge: challenge2.challenge, code: enrolled.recovery_codes[0] }, context);
  const challenge3 = await f.s.account.login({ login: 'admin', password }, context);
  assert.throws(() => f.s.account.completeLogin({ challenge: challenge3.challenge, code: enrolled.recovery_codes[0] }, context), status(401));
  assert.equal(f.s.account.account(f.user(second.token)).recovery_remaining, 9);
  rmSync(path.join(f.dir, 'security.key'));
  assert.throws(() => f.start(), /security.key/);
});

test('confirmação do navegador dura 16 horas desde o código, inclusive após reinício', async (t) => {
  const f = await fixture(t), enrolled = f.enroll(), credentials = { login: 'admin', password };
  f.advance(30000);
  const challenge = await f.s.account.login(credentials, context);
  const confirmed = f.s.account.completeLogin({ challenge: challenge.challenge, code: f.code(enrolled.secret) }, context);
  f.s.account.logout(confirmed.token, context);
  const restarted = f.start(), login = () => restarted.account.login(credentials, context, confirmed.browserToken);
  f.advance(16 * 3600000 - 1);
  const remembered = await login();
  assert.equal(remembered.user.id, f.admin.id);
  assert.throws(() => restarted.account.recent(restarted.session(remembered.token)), status(403, 'REAUTH_REQUIRED'));
  f.advance(1);
  assert.equal((await login()).requires_mfa, true);
});

test('login HTTP lembra o navegador após sair e volta a pedir o código após revogação ou troca de senha', async (t) => {
  const { request, json, setup, actor } = await httpFixture(t), admin = await setup(), browser = actor();
  const credentials = { login: 'admin', password };
  const challenge = await json('/login', 'POST', credentials, browser);
  assert.equal(challenge.requires_mfa, true);
  const confirmed = await request('/login/mfa', 'POST', { challenge: challenge.challenge, code: admin.codes[0] }, browser);
  assert.equal(confirmed.status, 200);
  const cookie = confirmed.headers.getSetCookie().find((value) => value.startsWith('comanda_mfa='));
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Max-Age=57600/);
  assert.ok(!(await confirmed.text()).includes(browser.cookies.get('comanda_mfa')));
  await json('/logout', 'POST', {}, browser);
  assert.equal((await json('/session', 'GET', undefined, browser)).user, null);
  assert.equal((await request('/login', 'POST', { ...credentials, password: 'errada' }, browser)).status, 401);
  assert.equal((await json('/login', 'POST', credentials, browser)).user.id, 1);
  await json('/logout', 'POST', {}, browser);
  await json('/security/sessions/revoke-others', 'POST', {}, admin);
  assert.equal((await json('/login', 'POST', credentials, browser)).requires_mfa, true);
  const newPassword = 'outra-frase-pessoal-segura';
  await json('/security/password', 'POST', { currentPassword: password, newPassword }, admin);
  await json('/logout', 'POST', {}, admin);
  assert.equal((await json('/login', 'POST', { login: 'admin', password: newPassword }, admin)).requires_mfa, true);
});

test('cadastro e reativação dispensam confirmação recente, mas seguem exclusivos do administrador', async (t) => {
  const f = await fixture(t), enrolled = f.enroll();
  const admin = () => f.user(enrolled.token);
  f.advance(300001);
  const staff = await f.s.mutate(admin(), 'cadastro-sem-confirmacao-0001', 'staff', {
    name: 'Maria', login: 'maria', password: temporary,
  });
  f.s.db.prepare('UPDATE users SET must_change=0 WHERE id=?').run(staff.id);
  const staffToken = f.s.issue(staff.id, context);
  assert.throws(() => f.s.mutate(f.user(staffToken), 'cadastro-sem-permissao-001', 'staff', {
    name: 'Outra', login: 'outra', password: temporary,
  }), status(403));
  f.s.db.prepare('UPDATE users SET active=0 WHERE id=?').run(staff.id);
  const restored = await f.s.mutate(admin(), 'reativar-sem-confirmacao-001', 'staff', {
    name: 'Maria', login: 'maria', password: temporary, reactivate: true,
  });
  assert.equal(restored.id, staff.id);
  assert.equal(restored.reactivated, true);
});

test('operações sensíveis pedem identidade recente, renovam token e revogam sessões alheias', async (t) => {
  const f = await fixture(t), enrolled = f.enroll(), otherAdmin = f.s.issue(1, context);
  const staff = await f.s.mutate(f.user(enrolled.token), 'cadastro-seguro-0003', 'staff', { name: 'Maria', login: 'maria', password: temporary, email: 'maria@example.com' });
  const staffToken = f.s.issue(staff.id, context);
  f.advance(300001);
  assert.throws(() => f.s.mutate(f.user(enrolled.token), 'remover-seguro-0001', 'removeStaff', { id: 2 }), status(403, 'REAUTH_REQUIRED'));
  await assert.rejects(() => f.s.account.changePassword(f.user(enrolled.token), { currentPassword: password, newPassword: 'outra-frase-pessoal-segura' }, context), status(403, 'REAUTH_REQUIRED'));
  const confirmed = await f.s.account.reauthenticate(f.user(enrolled.token), { password, code: f.code(enrolled.secret) }, context);
  assert.equal(f.user(enrolled.token), null);
  const own = f.user(confirmed.token), staffUser = f.user(staffToken);
  assert.equal(f.s.account.listSessions(staffUser).length, 1);
  assert.throws(() => f.s.account.revokeSession(staffUser, f.user(otherAdmin).sessionId, context), status(404));
  f.s.account.revokeSession(own, staffUser.sessionId, context); assert.equal(f.user(staffToken), null);
  f.s.account.revokeOthers(own, context); assert.equal(f.user(otherAdmin), null);
  const safe = JSON.stringify(f.s.account.listSessions(own));
  assert.ok(!safe.includes(confirmed.token));
  f.s.mutate(own, 'remover-seguro-0001', 'removeStaff', { id: 2 });
  assert.equal(f.s.staff(own, 'inactive')[0].id, staff.id);
});

test('administrador exclui pedido permanentemente sem confirmação recente e mantém auditoria', async (t) => {
  const f = await fixture(t), enrolled = f.enroll(), user = () => f.user(enrolled.token);
  f.s.mutate(user(), 'produto-exclusao-0001', 'product', { name: 'Suco', category: 'Bebidas', price: 1000 });
  const { id } = f.s.mutate(user(), 'pedido-exclusao-00001', 'open', { customer: 'Ana', items: [{ product: 1, price: 1000, qty: 1 }] });
  f.s.mutate(user(), 'parcela-exclusao-0001', 'pay', { id, amount: 500, balance: 1000, method: 'Pix' });
  f.advance(300001);
  assert.throws(() => f.s.account.recent(user()), status(403, 'REAUTH_REQUIRED'));
  const order = f.s.detail(id, user()), data = { id, version: order.version, reason: 'Lançamento duplicado' };
  const result = f.s.mutate(user(), 'excluir-sem-codigo-001', 'deleteOrder', data, context);
  assert.equal(result.status, 'deleted');
  assert.deepEqual(f.s.mutate(user(), 'excluir-sem-codigo-001', 'deleteOrder', data, context), result);
  assert.throws(() => f.s.detail(id, user()), status(404));
  assert.equal(f.s.db.prepare('SELECT count(*) AS n FROM payments WHERE order_id=?').get(id).n, 0);
  assert.equal(f.s.account.auditLog(user()).filter((event) => event.event === 'sensitive_deleteOrder').length, 1);
  assert.throws(() => f.s.mutate(user(), 'estorno-ainda-seguro-1', 'refund', { id }), status(403, 'REAUTH_REQUIRED'));
});

test('código de recuperação restaura administrador, invalida sessões e força novo autenticador', async (t) => {
  const f = await fixture(t), enrolled = f.enroll(), newPassword = 'outra-frase-pessoal-segura';
  await f.s.account.recoverAdmin({ login: 'admin', code: enrolled.recovery_codes[0], newPassword }, context);
  assert.equal(f.user(enrolled.token), null);
  assert.equal(f.s.db.prepare('SELECT count(*) AS n FROM recovery_codes').get().n, 0);
  const login = await f.s.account.login({ login: 'admin', password: newPassword }, context);
  assert.equal(login.user.needs_mfa_setup, true);
  assert.throws(() => f.s.account.access(f.user(login.token)), status(403, 'MFA_SETUP_REQUIRED'));
  await assert.rejects(() => f.s.account.recoverAdmin({ login: 'admin', code: enrolled.recovery_codes[0], newPassword: password }, context), status(401));
  assert.match(JSON.stringify(f.s.account.auditLog(f.admin)), /admin_recovered/);
});

test('desafios expiram e falhas de configuração MFA também têm limite persistente', async (t) => {
  const f = await fixture(t), pending = f.s.account.startEnrollment(f.user(f.raw));
  for (let i = 0; i < 5; i++) assert.throws(() => f.s.account.confirmEnrollment(f.user(f.raw), { enrollment: pending.enrollment, code: 'invalido' }, context), status(400));
  assert.throws(() => f.s.account.confirmEnrollment(f.user(f.raw), { enrollment: pending.enrollment, code: f.code(pending.secret) }, context), status(429));
  f.advance(600001);
  const renewed = await f.s.account.reauthenticate(f.user(f.raw), { password }, context);
  assert.throws(() => f.s.account.confirmEnrollment(f.user(renewed.token), { enrollment: pending.enrollment, code: f.code(pending.secret) }, context), status(409));
});

test('certificado local renova IP preservando autoridade, permissões e confiança criptográfica', { timeout: 20000, skip: process.platform !== 'linux' }, async (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), 'comanda-cert-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const names = { dns: ['localhost'], ips: ['127.0.0.1'] };
  const first = await ensureLocalTls(directory, names), ca = await readFile(first.caCert);
  assert.equal(first.changed, true);
  assert.equal((await ensureLocalTls(directory, names)).changed, false);
  const next = await ensureLocalTls(directory, { ...names, ips: [...names.ips, '192.168.2.100'] });
  assert.equal(next.changed, true); assert.deepEqual(await readFile(next.caCert), ca);
  const cert = new X509Certificate(await readFile(next.cert)), authority = new X509Certificate(ca);
  assert.ok(cert.verify(authority.publicKey)); assert.ok(cert.checkIP('192.168.2.100'));
  assert.equal(statSync(next.key).mode & 0o777, 0o600);
  assert.equal(statSync(path.join(directory, 'ca.key')).mode & 0o777, 0o600);
});

test('email confirma login uma vez, vincula navegador e permite confirmação de operações', async (t) => {
  const messages = [], f = await fixture(t, { sendEmail: async (message) => messages.push(message) });
  f.s.db.prepare("UPDATE users SET email='admin@example.com',totp_enabled=0 WHERE id=1").run();
  const login = await f.s.account.login({ login: 'admin', password }, context);
  assert.equal(login.mfa_method, 'email');
  assert.equal(login.token, undefined);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].email, 'admin@example.com');
  assert.match(messages[0].code, /^\d{6}$/);
  const stored = f.s.db.prepare('SELECT secret FROM security_challenges').get();
  assert.equal(stored.secret.includes(messages[0].code), false);
  assert.throws(() => f.s.account.completeLogin({ challenge: login.challenge, code: messages[0].code },
    { ...context, device: 'outro-aparelho' }), status(401));
  const done = f.s.account.completeLogin({ challenge: login.challenge, code: messages[0].code }, context);
  assert.equal(done.user.email, 'admin@example.com');
  assert.equal(done.user.needs_mfa_setup, false);
  assert.ok(done.token);
  assert.throws(() => f.s.account.completeLogin({ challenge: login.challenge, code: messages[0].code }, context), status(401));
  assert.ok((await f.s.account.login({ login: 'admin', password }, context, done.browserToken)).token);
  f.advance(300000);
  const user = f.user(done.token);
  const confirmation = await f.s.account.requestEmailConfirmation(user, { password }, context);
  assert.equal(messages.length, 2);
  await assert.rejects(() => f.s.account.reauthenticate(user, { password, code: messages[1].code }, context));
  const confirmed = await f.s.account.reauthenticate(user,
    { password, code: messages[1].code, challenge: confirmation.challenge }, context);
  assert.ok(confirmed.token);
  await assert.rejects(() => f.s.account.reauthenticate(f.user(confirmed.token),
    { password, code: messages[1].code, challenge: confirmation.challenge }, context));
});

test('email limita envios e tentativas, expira código e trata falha do serviço', async (t) => {
  const messages = [];
  let unavailable = true;
  const f = await fixture(t, { sendEmail: async (message) => {
    if (unavailable) throw Error('SMTP indisponível');
    messages.push(message);
  } });
  f.s.db.prepare("UPDATE users SET email='admin@example.com',totp_enabled=0 WHERE id=1").run();
  await assert.rejects(() => f.s.account.login({ login: 'admin', password }, context), /SMTP/);
  assert.equal(f.s.db.prepare('SELECT count(*) AS total FROM security_challenges').get().total, 0);
  unavailable = false;
  await assert.rejects(() => f.s.account.login({ login: 'admin', password }, context), status(429));
  f.advance(300000);
  const login = await f.s.account.login({ login: 'admin', password }, context);
  await assert.rejects(() => f.s.account.login({ login: 'admin', password }, context), status(429));
  const wrong = messages[0].code === '000000' ? '000001' : '000000';
  for (let i = 0; i < 5; i++)
    assert.throws(() => f.s.account.completeLogin({ challenge: login.challenge, code: wrong }, context), status(401));
  assert.equal(f.s.db.prepare('SELECT attempts FROM security_challenges').get().attempts, 5);
  f.advance(300000);
  const next = await f.s.account.login({ login: 'admin', password }, context);
  f.advance(300001);
  assert.throws(() => f.s.account.completeLogin({ challenge: next.challenge, code: messages[1].code }, context), status(401));
});

test('email invalida código após alteração da conta e preserva configuração na reabertura', async (t) => {
  const messages = [], f = await fixture(t, { sendEmail: async (message) => messages.push(message) });
  f.s.db.prepare("UPDATE users SET email='admin@example.com',totp_enabled=0 WHERE id=1").run();
  const login = await f.s.account.login({ login: 'admin', password }, context);
  f.s.db.prepare("UPDATE users SET email='novo@example.com' WHERE id=1").run();
  assert.throws(() => f.s.account.completeLogin({ challenge: login.challenge, code: messages[0].code }, context), status(401));
  assert.equal(f.start().db.prepare('SELECT email FROM users WHERE id=1').get().email, 'novo@example.com');
});

test('intervalo de email persiste após consumo do código, outro navegador e reinício até completar cinco minutos', async (t) => {
  const messages = [], f = await fixture(t, { sendEmail: async (message) => messages.push(message) });
  f.s.db.prepare("UPDATE users SET email='admin@example.com',totp_enabled=0 WHERE id=1").run();
  const login = await f.s.account.login({ login: 'admin', password }, context);
  const done = f.s.account.completeLogin({ challenge: login.challenge, code: messages[0].code }, context);
  assert.equal(f.s.db.prepare('SELECT count(*) AS total FROM security_challenges').get().total, 0);
  const restarted = f.start(), otherDevice = { ...context, device: 'outro-navegador', ip: '192.168.1.11' };
  await assert.rejects(() => restarted.account.login({ login: 'admin', password }, otherDevice), status(429));
  await assert.rejects(() => restarted.account.requestEmailConfirmation(restarted.account.session(done.token),
    { password }, context), status(429));
  f.advance(299999);
  await assert.rejects(() => restarted.account.login({ login: 'admin', password }, context),
    (error) => error.status === 429 && /5 minutos/.test(error.message));
  assert.equal(messages.length, 1);
  f.advance(1);
  const next = await restarted.account.login({ login: 'admin', password }, otherDevice);
  assert.equal(next.requires_mfa, true);
  assert.equal(messages.length, 2);
});

test('solicitações simultâneas em conexões diferentes reservam apenas um envio de email', async (t) => {
  const messages = [], f = await fixture(t, { sendEmail: async (message) => messages.push(message) });
  f.s.db.prepare("UPDATE users SET email='admin@example.com',totp_enabled=0 WHERE id=1").run();
  const other = f.start();
  const results = await Promise.allSettled([
    f.s.account.login({ login: 'admin', password }, context),
    other.account.login({ login: 'admin', password }, { ...context, device: 'outro-navegador' }),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  const rejected = results.find((result) => result.status === 'rejected');
  assert.equal(rejected.reason.status, 429);
  assert.equal(messages.length, 1);
});

test('atualização preserva o intervalo dos códigos de email emitidos pela versão anterior', async (t) => {
  const messages = [], f = await fixture(t, { sendEmail: async (message) => messages.push(message) });
  f.s.db.prepare("UPDATE users SET email='admin@example.com',totp_enabled=0 WHERE id=1").run();
  await f.s.account.login({ login: 'admin', password }, context);
  f.s.db.prepare('DELETE FROM email_delivery_limits').run();
  const restarted = f.start();
  await assert.rejects(() => restarted.account.login({ login: 'admin', password }, context), status(429));
  assert.equal(messages.length, 1);
  assert.equal(restarted.db.prepare('SELECT next_allowed FROM email_delivery_limits WHERE user_id=1').get().next_allowed,
    f.now() + 300000);
});

test('recuperação por email redefine senha de administrador com link de uso único', async (t) => {
  for (const role of ['admin']) {
    await t.test(role, async (t) => {
      const messages = [], f = await fixture(t, { sendEmail: async (message) => messages.push(message) });
      const target = role === 'staff'
        ? await f.s.mutate(f.admin, 'cadastro-email-reset-0001', 'staff',
          { name: 'Maria', login: 'maria', password: temporary, email: 'maria@example.com' })
        : f.admin;
      if (role === 'admin') f.s.db.prepare("UPDATE users SET email='admin@example.com' WHERE id=1").run();
      const email = role === 'admin' ? 'admin@example.com' : 'maria@example.com';
      const existing = f.s.issue(target.id, context, true);
      const resetContext = { ...context, origin: 'https://loja.example.com' };
      await f.s.account.requestPasswordReset({ login: target.login, email }, resetContext);
      assert.equal(messages.length, 1);
      assert.equal(messages[0].email, email);
      const link = new URL(messages[0].resetUrl);
      assert.equal(link.origin, resetContext.origin);
      assert.equal(link.pathname, '/redefinir-senha');
      assert.equal(link.search, '');
      const token = new URLSearchParams(link.hash.slice(1)).get('token');
      assert.match(token, /^[a-f0-9]{64}$/);
      assert.ok(!JSON.stringify(f.s.db.prepare('SELECT * FROM security_challenges').all()).includes(token));
      const restarted = f.start();
      assert.equal(restarted.account.validatePasswordReset({ token }).expires, f.now() + 300000);
      const newPassword = 'nova-senha-pessoal-8';
      await restarted.account.resetPassword({ token, newPassword, confirmPassword: newPassword }, resetContext);
      assert.equal(f.s.account.session(existing), null);
      assert.throws(() => restarted.account.validatePasswordReset({ token }), /inválido ou expirado/);
      await assert.rejects(() => restarted.account.resetPassword({ token, newPassword, confirmPassword: newPassword }, resetContext));
      await assert.rejects(() => restarted.account.login({ login: target.login, password: role === 'admin' ? password : temporary }, context), status(401));
      f.advance(300000);
      const login = await restarted.account.login({ login: target.login, password: newPassword }, context);
      if (role === 'staff') {
        assert.equal(login.user.must_change_password, false);
        assert.equal(login.user.mfa_enabled, false);
        assert.ok(login.token);
      } else assert.equal(login.mfa_method, 'email');
    });
  }
});

test('recuperação valida usuário e email e respeita intervalo persistente entre envios', async (t) => {
  const messages = [], f = await fixture(t, { sendEmail: async (message) => messages.push(message) });
  f.s.db.prepare("UPDATE users SET email='admin@example.com' WHERE id=1").run();
  const ctx = { ...context, origin: 'http://localhost:3181' };
  await assert.rejects(() => f.s.account.requestPasswordReset({ login: 'inexistente', email: 'admin@example.com' }, ctx),
    (error) => error.status === 404 && /Usuário não encontrado/.test(error.message));
  await assert.rejects(() => f.s.account.requestPasswordReset({ login: 'admin', email: 'outra@example.com' }, ctx),
    /email informado não corresponde/);
  assert.equal(messages.length, 0);
  const sent = await f.s.account.requestPasswordReset({ login: 'admin', email: 'ADMIN@example.com' }, ctx);
  assert.equal(sent.sent, true);
  assert.equal(sent.email, 'admin@example.com');
  assert.equal(messages.length, 1);
  const restarted = f.start();
  await assert.rejects(() => restarted.account.requestPasswordReset({ login: 'admin', email: 'admin@example.com' }, ctx), status(429));
  f.advance(299999);
  await assert.rejects(() => restarted.account.requestPasswordReset({ login: 'admin', email: 'admin@example.com' }, ctx), status(429));
  assert.equal(messages.length, 1);
  f.advance(1);
  await restarted.account.requestPasswordReset({ login: 'admin', email: 'admin@example.com' }, ctx);
  assert.equal(messages.length, 2);
  const oldToken = new URLSearchParams(new URL(messages[0].resetUrl).hash.slice(1)).get('token');
  assert.throws(() => restarted.account.validatePasswordReset({ token: oldToken }), /inválido ou expirado/);
});

test('redefinição rejeita acesso sem link, senha curta, confirmação diferente e link expirado', async (t) => {
  const messages = [], f = await fixture(t, { sendEmail: async (message) => messages.push(message) });
  f.s.db.prepare("UPDATE users SET email='admin@example.com' WHERE id=1").run();
  const ctx = { ...context, origin: 'http://localhost:3181' };
  assert.throws(() => f.s.account.validatePasswordReset({}), /inválido ou expirado/);
  await f.s.account.requestPasswordReset({ login: 'admin', email: 'admin@example.com' }, ctx);
  const token = new URLSearchParams(new URL(messages[0].resetUrl).hash.slice(1)).get('token');
  await assert.rejects(() => f.s.account.resetPassword({ token, newPassword: '5827041', confirmPassword: '5827041' }, ctx), /8 a 128/);
  await assert.rejects(() => f.s.account.resetPassword({ token, newPassword: '58270416', confirmPassword: 'outra-senha' }, ctx), /iguais/);
  assert.ok(f.s.account.validatePasswordReset({ token }));
  f.advance(300000);
  assert.throws(() => f.s.account.validatePasswordReset({ token }), /inválido ou expirado/);
  await assert.rejects(() => f.s.account.resetPassword({ token, newPassword: '58270416', confirmPassword: '58270416' }, ctx), /inválido ou expirado/);
});

test('link de redefinição é invalidado por mudança de email ou desativação da conta', async (t) => {
  const messages = [], f = await fixture(t, { sendEmail: async (message) => messages.push(message) });
  f.s.db.prepare("UPDATE users SET email='admin@example.com' WHERE id=1").run();
  await f.s.account.requestPasswordReset({ login: 'admin', email: 'admin@example.com' }, { ...context, origin: 'http://localhost:3181' });
  const token = new URLSearchParams(new URL(messages[0].resetUrl).hash.slice(1)).get('token');
  f.s.db.prepare("UPDATE users SET email='outra@example.com' WHERE id=1").run();
  assert.throws(() => f.s.account.validatePasswordReset({ token }), /inválido ou expirado/);
  f.s.db.prepare("UPDATE users SET email='admin@example.com',active=0 WHERE id=1").run();
  assert.throws(() => f.s.account.validatePasswordReset({ token }), /inválido ou expirado/);
});

test('duas redefinições simultâneas consomem o mesmo link apenas uma vez', async (t) => {
  const messages = [], f = await fixture(t, { sendEmail: async (message) => messages.push(message) });
  f.s.db.prepare("UPDATE users SET email='admin@example.com' WHERE id=1").run();
  await f.s.account.requestPasswordReset({ login: 'admin', email: 'admin@example.com' }, { ...context, origin: 'http://localhost:3181' });
  const token = new URLSearchParams(new URL(messages[0].resetUrl).hash.slice(1)).get('token');
  const results = await Promise.allSettled([
    f.s.account.resetPassword({ token, newPassword: '58270416', confirmPassword: '58270416' }, context),
    f.start().account.resetPassword({ token, newPassword: 'nova-senha-8', confirmPassword: 'nova-senha-8' }, context),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter((result) => result.status === 'rejected').length, 1);
});

test('funcionários usam redefinição administrativa e links de email legados são recusados', async (t) => {
  const messages = [], f = await fixture(t, { sendEmail: async (message) => messages.push(message) });
  const enrolled = f.enroll(), admin = f.user(enrolled.token);
  const staff = await f.s.mutate(admin, 'cadastro-email-reset-0002', 'staff', { name: 'Maria', login: 'maria', password: temporary });
  assert.equal(staff.email, undefined);
  assert.equal(f.s.db.prepare('SELECT email FROM users WHERE id=?').get(staff.id).email, null);
  const token = 'a'.repeat(64);
  f.s.db.prepare("UPDATE users SET email='maria@example.com' WHERE id=?").run(staff.id);
  const current = f.s.db.prepare('SELECT * FROM users WHERE id=?').get(staff.id);
  f.s.db.prepare(`INSERT INTO security_challenges(token,user_id,kind,secret,expires,password_version)
    VALUES(?,?,'password-reset',?,?,?)`).run(digest(token), staff.id,
    'maria@example.com', f.now() + 300000, current.password_changed);
  await assert.rejects(() => f.s.account.requestPasswordReset({ login: 'maria', email: 'maria@example.com' }, context),
    (error) => error.status === 403 && /administrador/.test(error.message));
  assert.throws(() => f.s.account.validatePasswordReset({ token }), /inválido ou expirado/);
  await assert.rejects(() => f.s.account.resetPassword({ token, newPassword: password, confirmPassword: password }, context), /inválido ou expirado/);
  assert.equal(f.s.staff(admin).find((user) => user.id === staff.id).email, undefined);
  f.s.db.prepare("UPDATE users SET email='admin@example.com' WHERE id=1").run();
  f.s.db.prepare("DELETE FROM security_meta WHERE key='admin_email_only_v1'").run();
  const restarted = f.start();
  assert.equal(restarted.db.prepare('SELECT email FROM users WHERE id=?').get(staff.id).email, null);
  assert.equal(restarted.db.prepare('SELECT token FROM security_challenges WHERE user_id=?').get(staff.id), undefined);
  assert.equal(restarted.db.prepare('SELECT email FROM users WHERE id=1').get().email, 'admin@example.com');
  await restarted.account.resetStaff(restarted.account.session(enrolled.token), staff.id, { password }, context,
    'redefinir-sem-email-001');
  const login = await restarted.account.login({ login: 'maria', password }, context);
  assert.equal(login.user.must_change_password, true);
  assert.equal(login.user.email, undefined);
  assert.equal(messages.length, 0);
});

test('API disponibiliza solicitação e validação de recuperação de qualquer conta sem sessão', async (t) => {
  const f = await httpFixture(t);
  const requested = await f.request('/recovery', 'POST', { login: 'desconhecido', email: 'conta@example.com' });
  assert.equal(requested.status, 404);
  assert.match((await requested.json()).error, /Usuário não encontrado/);
  assert.equal((await f.request('/recovery/validate', 'POST', { token: 'a'.repeat(64) })).status, 400);
  assert.equal((await f.request('/recovery/reset', 'POST',
    { token: 'a'.repeat(64), newPassword: '58270416', confirmPassword: '58270416' })).status, 400);
});

test('cadastro exige email só do administrador e aceita funcionários sem email pela API e /action', async (t) => {
  const f = await httpFixture(t), admin = f.actor();
  const adminData = { name: 'Admin', login: 'admin', password };
  for (const email of [undefined, '', 'email-invalido']) {
    const response = await f.request('/setup', 'POST', { ...adminData, email }, admin);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /email válido/);
  }
  const created = await f.json('/setup', 'POST', { ...adminData, email: 'ADMIN@example.com' }, admin);
  assert.equal(created.user.email, 'admin@example.com');
  const staffData = { name: 'Maria', login: 'maria', password: temporary };
  const staff = await f.json('/staff', 'POST', staffData, admin);
  assert.equal(staff.email, undefined);
  const other = await f.json('/action', 'POST',
    { key: 'cadastro-sem-email-0001', action: 'staff', data: { ...staffData, login: 'outra', email: 'ignorado' } }, admin);
  assert.equal(other.email, undefined);
  const store = openStore(path.join(f.data, 'comanda.sqlite'));
  f.trackDb(store.db);
  store.db.prepare('UPDATE users SET active=0,email=NULL WHERE id=?').run(staff.id);
  const restored = await f.json('/staff', 'POST', { ...staffData, reactivate: true }, admin);
  assert.equal(restored.email, undefined);
  assert.equal(restored.reactivated, true);
  assert.equal((await f.request('/staff/' + staff.id + '/email', 'POST', { email: 'maria@example.com' }, admin)).status, 404);
  const denied = await f.request('/recovery', 'POST', { login: 'maria', email: 'maria@example.com' });
  assert.equal(denied.status, 403);
  assert.match((await denied.json()).error, /administrador/);
});

test('solicitação de recuperação com somente usuário e email não exige nova senha', async (t) => {
  const f = await httpFixture(t), admin = f.actor();
  await f.json('/setup', 'POST', { name: 'Admin', login: 'admin', password, email: 'admin@example.com' }, admin);
  const store = openStore(path.join(f.data, 'comanda.sqlite'));
  f.trackDb(store.db);
  // Um email emitido há pouco exige somente a resposta de espera, sem acionar SMTP.
  store.db.prepare('INSERT INTO email_delivery_limits(user_id,next_allowed) VALUES(1,?)').run(Date.now() + 300000);
  const response = await f.request('/recovery', 'POST', { login: 'admin', email: 'admin@example.com' });
  assert.equal(response.status, 429);
  const result = await response.json();
  assert.match(result.error, /5 minutos/);
  assert.ok(!result.error.includes('8 a 128'));
});

test('recuperação confirma envio somente após aceitação pelo serviço de email', async (t) => {
  let accept, deliveries = 0;
  const f = await fixture(t, { sendEmail: () => {
    deliveries++;
    return new Promise((resolve) => { accept = resolve; });
  } });
  f.s.db.prepare("UPDATE users SET email='admin@example.com' WHERE id=1").run();
  const ctx = { ...context, origin: 'https://loja.example.com' };
  let completed = false;
  const pending = f.s.account.requestPasswordReset({ login: 'admin', email: 'admin@example.com' }, ctx)
    .then((result) => { completed = true; return result; });
  assert.equal(deliveries, 1);
  assert.equal(completed, false);
  await assert.rejects(() => f.s.account.requestPasswordReset({ login: 'admin', email: 'admin@example.com' }, ctx), status(429));
  accept();
  assert.equal((await pending).sent, true);
});

test('recuperação informa falha de envio e elimina o link incompleto preservando os cinco minutos', async (t) => {
  const f = await fixture(t, { sendEmail: async () => { throw Error('SMTP recusou'); } });
  f.s.db.prepare("UPDATE users SET email='admin@example.com' WHERE id=1").run();
  const ctx = { ...context, origin: 'https://loja.example.com' };
  await assert.rejects(() => f.s.account.requestPasswordReset({ login: 'admin', email: 'admin@example.com' }, ctx),
    (error) => error.status === 503 && /Tente novamente/.test(error.message));
  assert.equal(f.s.db.prepare("SELECT count(*) AS n FROM security_challenges WHERE kind='password-reset'").get().n, 0);
  assert.equal(f.s.account.auditLog(f.admin).some((event) => event.event === 'password_reset_requested'), false);
  await assert.rejects(() => f.start().account.requestPasswordReset({ login: 'admin', email: 'admin@example.com' }, ctx), status(429));
});

test('recuperação verifica conta ativa e email cadastrado antes de tentar enviar', async (t) => {
  let deliveries = 0;
  const f = await fixture(t, { sendEmail: async () => { deliveries++; } });
  const ctx = { ...context, origin: 'https://loja.example.com' };
  await assert.rejects(() => f.s.account.requestPasswordReset({ login: 'admin', email: 'admin@example.com' }, ctx),
    /sem email cadastrado/);
  f.s.db.prepare("UPDATE users SET active=0,email='admin@example.com' WHERE id=1").run();
  await assert.rejects(() => f.s.account.requestPasswordReset({ login: 'admin', email: 'admin@example.com' }, ctx),
    (error) => error.status === 403 && /inativa/.test(error.message));
  assert.equal(deliveries, 0);
  assert.equal(f.s.db.prepare('SELECT count(*) AS n FROM email_delivery_limits').get().n, 0);
});

test('primeiro login após redefinir usa a confirmação do email uma vez no navegador original, inclusive após reinício', async (t) => {
  const messages = [], f = await fixture(t, { sendEmail: async (message) => messages.push(message) });
  f.s.db.prepare("UPDATE users SET email='admin@example.com' WHERE id=1").run();
  const ctx = { ...context, origin: 'https://loja.example.com' };
  await f.s.account.requestPasswordReset({ login: 'admin', email: 'admin@example.com' }, ctx);
  const token = new URLSearchParams(new URL(messages[0].resetUrl).hash.slice(1)).get('token');
  const newPassword = 'nova-senha-pessoal-8';
  const reset = await f.s.account.resetPassword({ token, newPassword, confirmPassword: newPassword }, ctx);
  assert.match(reset.resetLoginToken, /^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(f.s.db.prepare('SELECT * FROM security_challenges').all()).includes(reset.resetLoginToken));
  const restarted = f.start();
  await assert.rejects(() => restarted.account.login({ login: 'admin', password: 'senha-incorreta' },
    context, undefined, reset.resetLoginToken), status(401));
  await assert.rejects(() => restarted.account.login({ login: 'admin', password: newPassword },
    { ...context, device: 'outro-navegador' }, undefined, reset.resetLoginToken), status(429));
  const login = await restarted.account.login({ login: 'admin', password: newPassword }, context, undefined, reset.resetLoginToken);
  assert.ok(login.token);
  assert.equal(login.requires_mfa, undefined);
  assert.equal(login.user.mfa_enabled, true);
  assert.equal(login.resetLoginConsumed, true);
  assert.equal(messages.length, 1);
  restarted.account.recent(restarted.account.session(login.token));
  await assert.rejects(() => restarted.account.login({ login: 'admin', password: newPassword },
    context, undefined, reset.resetLoginToken), status(429));
  f.advance(300000);
  assert.equal((await restarted.account.login({ login: 'admin', password: newPassword },
    context, undefined, reset.resetLoginToken)).requires_mfa, true);
  assert.equal(messages.length, 2);
});

test('confirmação de primeiro login após redefinição expira com o prazo de navegador confirmado', async (t) => {
  const messages = [], f = await fixture(t, { sendEmail: async (message) => messages.push(message) });
  f.s.db.prepare("UPDATE users SET email='admin@example.com' WHERE id=1").run();
  const ctx = { ...context, origin: 'https://loja.example.com' };
  await f.s.account.requestPasswordReset({ login: 'admin', email: 'admin@example.com' }, ctx);
  const token = new URLSearchParams(new URL(messages[0].resetUrl).hash.slice(1)).get('token');
  const newPassword = 'nova-senha-pessoal-8';
  const reset = await f.s.account.resetPassword({ token, newPassword, confirmPassword: newPassword }, ctx);
  f.advance(16 * 3600000);
  const login = await f.s.account.login({ login: 'admin', password: newPassword }, context, undefined, reset.resetLoginToken);
  assert.equal(login.requires_mfa, true);
  assert.equal(login.token, undefined);
  assert.equal(messages.length, 2);
});

test('dois logins simultâneos consomem a confirmação após redefinição apenas uma vez', async (t) => {
  const messages = [], f = await fixture(t, { sendEmail: async (message) => messages.push(message) });
  f.s.db.prepare("UPDATE users SET email='admin@example.com' WHERE id=1").run();
  const ctx = { ...context, origin: 'https://loja.example.com' };
  await f.s.account.requestPasswordReset({ login: 'admin', email: 'admin@example.com' }, ctx);
  const token = new URLSearchParams(new URL(messages[0].resetUrl).hash.slice(1)).get('token');
  const newPassword = 'nova-senha-pessoal-8';
  const reset = await f.s.account.resetPassword({ token, newPassword, confirmPassword: newPassword }, ctx);
  const results = await Promise.allSettled([
    f.s.account.login({ login: 'admin', password: newPassword }, context, undefined, reset.resetLoginToken),
    f.start().account.login({ login: 'admin', password: newPassword }, context, undefined, reset.resetLoginToken),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.find((result) => result.status === 'rejected').reason.status, 429);
  assert.equal(messages.length, 1);
  assert.equal(f.s.db.prepare('SELECT count(*) AS n FROM sessions').get().n, 1);
});

test('API guarda confirmação após redefinição em cookie HttpOnly e permite o primeiro login sem novo email', async (t) => {
  const f = await httpFixture(t), browser = f.actor();
  await f.json('/setup', 'POST', { name: 'Admin', login: 'admin', password, email: 'admin@example.com' }, browser);
  const store = openStore(path.join(f.data, 'comanda.sqlite'));
  f.trackDb(store.db);
  const token = randomBytes(32).toString('hex');
  store.db.prepare(`INSERT INTO security_challenges(token,user_id,kind,secret,expires,password_version)
    SELECT ?,id,'password-reset',email,?,password_changed FROM users WHERE id=1`).run(digest(token), Date.now() + 300000);
  store.db.prepare('INSERT INTO email_delivery_limits(user_id,next_allowed) VALUES(1,?)').run(Date.now() + 300000);
  const newPassword = 'nova-senha-pessoal-8';
  const response = await f.request('/recovery/reset', 'POST', { token, newPassword, confirmPassword: newPassword }, browser);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.resetLoginToken, undefined);
  assert.ok(body.message);
  const cookie = response.headers.getSetCookie().find((value) => value.startsWith('comanda_reset_login='));
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Path=\/api\/login/);
  assert.equal((await f.json('/session', 'GET', undefined, browser)).user, null);
  const loggedIn = await f.request('/login', 'POST', { login: 'admin', password: newPassword }, browser);
  assert.equal(loggedIn.status, 200);
  const loggedBody = await loggedIn.json();
  assert.equal(loggedBody.user.login, 'admin');
  assert.equal(loggedBody.requires_mfa, undefined);
  assert.equal(loggedBody.resetLoginConsumed, undefined);
  assert.equal(typeof loggedBody.csrf_token, 'string');
  assert.ok(loggedIn.headers.getSetCookie().some((value) => value.startsWith('comanda_reset_login=;') && value.includes('Max-Age=0')));
  assert.equal((await f.json('/session', 'GET', undefined, browser)).user.login, 'admin');
  await f.json('/logout', 'POST', {}, browser);
  assert.equal((await f.request('/login', 'POST', { login: 'admin', password: newPassword }, browser)).status, 429);
});

test('primeiro login preserva os cinco minutos de confirmação sensível desde a redefinição', async (t) => {
  const messages = [], f = await fixture(t, { sendEmail: async (message) => messages.push(message) });
  f.s.db.prepare("UPDATE users SET email='admin@example.com' WHERE id=1").run();
  const ctx = { ...context, origin: 'https://loja.example.com' };
  await f.s.account.requestPasswordReset({ login: 'admin', email: 'admin@example.com' }, ctx);
  const token = new URLSearchParams(new URL(messages[0].resetUrl).hash.slice(1)).get('token');
  const newPassword = 'nova-senha-pessoal-8';
  const reset = await f.s.account.resetPassword({ token, newPassword, confirmPassword: newPassword }, ctx);
  f.advance(240000);
  const login = await f.s.account.login({ login: 'admin', password: newPassword }, context, undefined, reset.resetLoginToken);
  assert.ok(login.token);
  assert.equal(login.requires_mfa, undefined);
  assert.equal(messages.length, 1);
  f.s.account.recent(f.s.account.session(login.token));
  f.advance(60001);
  assert.throws(() => f.s.account.recent(f.s.account.session(login.token)), status(403, 'REAUTH_REQUIRED'));
});
