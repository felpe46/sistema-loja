import { randomInt } from 'node:crypto';
import { admin, check, field, integer, Problem } from '../domain/validation.mjs';
import { email as validateEmail } from '../domain/email.mjs';
import { password as validatePassword } from '../domain/password.mjs';
import { publicUser } from './auth.mjs';
export const rememberedLoginSeconds = 16 * 60 * 60;
const fail = (message, code, status = 403) => { throw Object.assign(new Problem(message, status), { code }); };
const normalizeRecovery = (value) => String(value || '').toLowerCase().replace(/[-\s]/g, '');
export function createAccountSecurity({ repository: repo, auth, security, database, clock, policy = {}, sendEmail }) {
  const idleAdmin = policy.idleAdmin ?? 15 * 60000, idleStaff = policy.idleStaff ?? 30 * 60000,
    lifetime = policy.lifetime ?? 12 * 3600000, recentTime = 5 * 60000;
  const idle = (role) => role === 'admin' ? idleAdmin : idleStaff;
  const meta = (context = {}) => ({ ip: String(context.ip || 'local').slice(0, 64),
    agent: String(context.agent || 'Dispositivo').slice(0, 250), device: String(context.device || 'local').slice(0, 64) });
  function audit(event, actor, target, context = {}, success = true) {
    const m = meta(context);
    repo.audit({ event, actor, target, at: clock(), ip: m.ip, device: m.agent, success });
  }
  function keys(login, context) {
    const m = meta(context);
    return [[`account:${security.digest(String(login).trim().toLowerCase().slice(0, 80))}`, 5],
      [`device:${security.digest(m.device + ':' + m.ip)}`, 10], [`ip:${security.digest(m.ip)}`, 60]];
  }
  function attempt(login, context) {
    const now = clock();
    for (const [key] of keys(login, context)) {
      const limit = repo.limit(key);
      if (limit?.blocked_until > now) fail('Muitas tentativas. Aguarde alguns instantes e tente novamente.', 'LOGIN_THROTTLED', 429);
    }
  }
  function failure(login, context, event = 'login_failed', target = null) {
    const now = clock();
    database.tx(() => {
      for (const [key, threshold] of keys(login, context)) {
        const previous = repo.limit(key), current = previous && previous.started > now - 900000 ? previous : null,
          attempts = (current?.attempts || 0) + 1;
        const delay = attempts >= threshold ? Math.min(900000, 30000 * 2 ** Math.min(5, attempts - threshold)) : 0;
        repo.setLimit(key, attempts, current?.started ?? now, now + delay);
      }
      audit(event, null, target, context, false);
    });
  }
  function success(login, context) {
    for (const [key] of keys(login, context).slice(0, 2)) repo.clearLimit(key);
  }
  function session(token) {
    const s = repo.session(security.digest(token));
    if (!s) return null;
    const user = repo.user(s.user_id), now = clock();
    if (s.expires <= now || s.last_activity + idle(user.role) <= now || (user.temp_expires && user.temp_expires <= now)) {
      repo.deleteSession(s.id);
      return null;
    }
    return { ...publicUser(user), sessionId: s.id, reauthenticated: s.reauthenticated,
      sessionExpires: s.expires, idleExpires: s.last_activity + idle(user.role) };
  }
  function live(user) {
    const s = user?.sessionId && repo.sessionId(user.sessionId), current = s && repo.user(s.user_id), now = clock();
    check(s && current?.active === 1 && s.user_id === user.id && s.expires > now &&
      s.last_activity + idle(current.role) > now && (!current.temp_expires || current.temp_expires > now),
      'Entre para continuar.', 401);
    return { ...publicUser(current), sessionId: s.id, reauthenticated: s.reauthenticated,
      sessionExpires: s.expires, idleExpires: s.last_activity + idle(current.role) };
  }
  function createSession(id, context, recent, confirmedAt) {
    const user = repo.user(id), now = clock();
    check(user?.active === 1, 'Entre para continuar.', 401);
    const raw = security.token(), m = meta(context);
    repo.cleanup(now);
    repo.issue({ hash: security.digest(raw), user: id, id: security.token().slice(0, 32),
      now, expires: now + lifetime, recent: recent ? (confirmedAt ?? now) : 0, ip: m.ip, agent: m.agent, device: m.device });
    return raw;
  }
  const issue = (id, context = {}, recent = false) => database.tx(() => createSession(id, context, recent));
  function rememberBrowser(id, context) {
    const token = security.token();
    repo.rememberBrowser(id, meta(context).device, security.digest(token), clock() + rememberedLoginSeconds * 1000);
    return token;
  }
  function access(user) {
    check(user, 'Entre para continuar.', 401);
    if (user.must_change_password) fail('Defina sua senha pessoal para continuar.', 'PASSWORD_CHANGE_REQUIRED');
    if (user.needs_mfa_setup) fail('Ative a autenticação adicional para continuar.', 'MFA_SETUP_REQUIRED');
  }
  function recent(user) {
    if (!user.sessionId || !user.reauthenticated || user.reauthenticated < clock() - recentTime)
      fail('Confirme sua identidade para concluir esta operação.', 'REAUTH_REQUIRED');
  }
  function rotate(user) {
    const raw = security.token();
    repo.rotate(user.sessionId, security.digest(raw), clock());
    return { user: publicUser(repo.user(user.id)), token: raw };
  }
  async function login(data, context, browserToken, resetLoginToken) {
    attempt(data.login, context);
    let user;
    try { user = await auth.login(data); }
    catch (error) { if (error.status === 401) failure(data.login, context); throw error; }
    if (/^[a-f0-9]{64}$/.test(resetLoginToken || '')) {
      const result = database.tx(() => {
        const hash = security.digest(resetLoginToken), grant = repo.challenge(hash), current = repo.user(user.id);
        if (!grant || grant.kind !== 'post-reset-login' || grant.user_id !== user.id || grant.expires <= clock() ||
          current?.active !== 1 || grant.password_version !== current.password_changed) return null;
        const saved = JSON.parse(grant.secret);
        if (saved.device !== meta(context).device || saved.email !== current.email) return null;
        repo.deleteChallenge(hash);
        success(user.login, context);
        audit('login_after_password_reset', user.id, user.id, context);
        const confirmedAt = grant.expires - rememberedLoginSeconds * 1000;
        return { user: publicUser(current), token: createSession(user.id, context, true, confirmedAt), resetLoginConsumed: true };
      });
      if (result) return result;
    }
    if (user.role === 'admin' && repo.user(user.id).email) {
      const current = repo.user(user.id);
      const remembered = /^[a-f0-9]{64}$/.test(browserToken || '') &&
        repo.rememberedBrowser(user.id, meta(context).device, security.digest(browserToken), clock());
      if (!remembered) {
        const result = await emailChallenge(current, 'login-email', context);
        return { ...result, requires_mfa: true, mfa_method: 'email' };
      }
    }
    return database.tx(() => {
      const current = repo.user(user.id);
      if (current.role === 'admin' && current.totp_enabled && !current.email) {
        const remembered = /^[a-f0-9]{64}$/.test(browserToken || '') &&
          repo.rememberedBrowser(user.id, meta(context).device, security.digest(browserToken), clock());
        if (!remembered) {
          const raw = security.token();
          repo.saveChallenge({ hash: security.digest(raw), user: user.id, kind: 'login',
            secret: null, expires: clock() + 300000, version: current.password_changed });
          return { challenge: raw, requires_mfa: true };
        }
      }
      success(user.login, context);
      const raw = createSession(user.id, context, false);
      audit(current.role === 'admin' && current.totp_enabled ? 'login_remembered_browser' : 'login_succeeded', user.id, user.id, context);
      return { user, token: raw };
    });
  }
  async function emailChallenge(user, kind, context, sessionId = '') {
    const raw = security.token(), hash = security.digest(raw), code = String(randomInt(0, 1000000)).padStart(6, '0'),
      expires = clock() + 300000;
    database.tx(() => {
      reserveEmail(user, expires);
      repo.invalidateEmailChallenges(user.id, kind);
      repo.saveChallenge({ hash, user: user.id, kind,
        secret: JSON.stringify({ hash: security.emailCodeHash(raw + ':' + code), email: user.email,
          device: meta(context).device, sessionId }),
        expires, version: user.password_changed });
    });
    try { await sendEmail({ email: user.email, code }); }
    catch (error) { repo.deleteChallenge(hash); throw error; }
    return { challenge: raw, expires };
  }
  function verifyEmail(user, challenge, code, kind, context, sessionId = '') {
    const hash = typeof challenge === 'string' && security.digest(challenge), c = hash && repo.challenge(hash);
    if (!c || c.kind !== kind || c.user_id !== user.id || c.expires <= clock() ||
      c.password_version !== user.password_changed || c.attempts >= 5) return false;
    const saved = JSON.parse(c.secret);
    const valid = saved.email === user.email && saved.device === meta(context).device &&
      saved.sessionId === sessionId && typeof code === 'string' && /^\d{6}$/.test(code) &&
      security.equal(saved.hash, security.emailCodeHash(challenge + ':' + code));
    if (valid) repo.deleteChallenge(hash);
    else repo.failedChallenge(hash);
    return valid;
  }
  async function requestEmailConfirmation(user, data, context) {
    admin(user);
    attempt(user.login, context);
    const current = repo.user(user.id);
    check(current.email, 'Esta conta usa o aplicativo autenticador.');
    const valid = await security.verify(data.password, current.password);
    if (!valid) {
      failure(user.login, context, 'identity_failed', user.id);
      throw new Problem('Senha incorreta.', 401);
    }
    live(user);
    check(repo.user(user.id).password === current.password, 'O acesso mudou. Entre novamente.', 401);
    return emailChallenge(current, 'reauth-email', context, user.sessionId);
  }
  function reserveEmail(user, expires) {
    const previous = repo.emailDeliveryLimit(user.id);
    check(!previous || previous.next_allowed <= clock(),
      'Aguarde o prazo de 5 minutos desde a última solicitação para pedir outro email.', 429);
    repo.reserveEmailDelivery(user.id, expires);
  }
  async function requestPasswordReset(data, context) {
    const login = field(data.login, 'usuário', 40).toLowerCase(), user = repo.login(login);
    check(user, 'Usuário não encontrado. Confira o usuário informado.', 404);
    check(user.active === 1, 'Esta conta está inativa. Entre em contato com o administrador.', 403);
    check(user.email, 'Esta conta está sem email cadastrado. Entre em contato com o administrador.');
    const email = validateEmail(data.email);
    check(user.email.trim().toLowerCase() === email, 'O email informado não corresponde ao cadastrado para este usuário.');
    const raw = security.token(), hash = security.digest(raw), expires = clock() + 300000;
    database.tx(() => {
      reserveEmail(user, expires);
      repo.invalidateEmailChallenges(user.id, 'password-reset');
      repo.saveChallenge({ hash, user: user.id, kind: 'password-reset', secret: user.email,
        expires, version: user.password_changed });
    });
    try {
      const origin = new URL(context.origin);
      check(['http:', 'https:'].includes(origin.protocol) && !origin.username && !origin.password,
        'Endereço do sistema inválido.');
      await sendEmail({ email, resetUrl: origin.origin + '/redefinir-senha#token=' + raw });
      audit('password_reset_requested', null, user.id, context);
    } catch {
      repo.deleteChallenge(hash);
      throw new Problem('Não foi possível enviar o link de recuperação. Tente novamente após cinco minutos.', 503);
    }
    return { sent: true, email, expires,
      message: 'Confira sua caixa de entrada e o spam. O link para redefinir sua senha vale por cinco minutos.' };
  }
  function passwordResetCandidate(token) {
    const hash = typeof token === 'string' && /^[a-f0-9]{64}$/.test(token) && security.digest(token);
    const challenge = hash && repo.challenge(hash), user = challenge && repo.user(challenge.user_id);
    check(challenge && challenge.kind === 'password-reset' && challenge.expires > clock() &&
      user?.active === 1 && challenge.secret === user.email && challenge.password_version === user.password_changed,
      'Link inválido ou expirado. Solicite uma nova recuperação de conta.');
    return { hash, user, challenge };
  }
  function validatePasswordReset(data) {
    return { expires: passwordResetCandidate(data.token).challenge.expires };
  }
  async function resetPassword(data, context) {
    const candidate = passwordResetCandidate(data.token);
    validatePassword(data.newPassword);
    check(data.newPassword === data.confirmPassword, 'As senhas precisam ser iguais.');
    const hash = await security.protect(data.newPassword);
    return database.tx(() => {
      const { user } = passwordResetCandidate(data.token);
      check(user.password === candidate.user.password, 'O acesso mudou. Solicite um novo link.');
      repo.credential(user.id, hash, false, null, clock());
      repo.revoke(user.id);
      repo.invalidateChallenges(user.id);
      audit('password_reset_completed', user.id, user.id, context);
      const result = { message: 'Senha redefinida. Entre com sua nova senha.' };
      if (user.role === 'admin') {
        const raw = security.token();
        repo.saveChallenge({ hash: security.digest(raw), user: user.id, kind: 'post-reset-login',
          secret: JSON.stringify({ device: meta(context).device, email: user.email }),
          expires: clock() + rememberedLoginSeconds * 1000, version: repo.user(user.id).password_changed });
        result.resetLoginToken = raw;
      }
      return result;
    });
  }
  function updateStaffEmail(user, id, data, context) {
    admin(user); access(user); recent(user);
    const email = validateEmail(data.email);
    return database.tx(() => {
      recent(live(user));
      const target = repo.user(integer(id));
      check(target?.role === 'staff' && target.active === 1, 'Funcionário indisponível.', 404);
      if (target.email === email) return { user: publicUser(target) };
      repo.setEmail(target.id, email);
      repo.invalidateChallenges(target.id);
      audit('recovery_email_updated', user.id, target.id, context);
      return { user: publicUser(repo.user(target.id)) };
    });
  }
  function verifySecond(user, code) {
    if (/^\d{6}$/.test(code || '')) {
      const counter = security.mfaCounter(security.decrypt(user.totp_secret), code, clock());
      return counter !== null && repo.useCounter(user.id, counter) === 1;
    }
    const value = normalizeRecovery(code);
    return /^[a-f0-9]{24}$/.test(value) && repo.useRecovery(user.id, security.digest(value), clock()) === 1;
  }
  function completeLogin(data, context) {
    let user;
    const result = database.tx(() => {
      const hash = typeof data.challenge === 'string' && security.digest(data.challenge);
      const c = hash && repo.challenge(hash);
      user = c && repo.user(c.user_id);
      check(c && ['login', 'login-email'].includes(c.kind) && c.expires > clock() && user?.role === 'admin' && user.active === 1 && (user.email || user.totp_enabled) &&
        c.password_version === user.password_changed, 'Confirmação inválida ou expirada. Entre novamente.', 401);
      attempt(user.login, context);
      if (!(user.email ? verifyEmail(user, data.challenge, data.code, 'login-email', context) :
        c.kind === 'login' && verifySecond(user, data.code))) return;
      repo.deleteChallenge(hash);
      success(user.login, context);
      audit('login_mfa_succeeded', user.id, user.id, context);
      return { user: publicUser(user), token: createSession(user.id, context, true), browserToken: rememberBrowser(user.id, context) };
    });
    if (!result) {
      failure(user.login, context, 'mfa_failed', user.id);
      throw new Problem('Código inválido ou já utilizado. Confira o código atual.', 401);
    }
    return result;
  }
  async function changePassword(user, data, context) {
    attempt(user.login, context);
    const current = repo.user(user.id);
    if (current.role === 'admin' && (current.totp_enabled || current.email)) recent(user);
    const valid = await security.verify(data.currentPassword, current.password);
    if (!valid) { failure(user.login, context, 'password_change_failed', user.id); throw new Problem('Senha atual incorreta.'); }
    validatePassword(data.newPassword);
    check(data.newPassword !== data.currentPassword, 'Escolha uma senha diferente da atual.');
    const hash = await security.protect(data.newPassword);
    return database.tx(() => {
      live(user);
      check(repo.user(user.id).password === current.password, 'O acesso mudou. Entre novamente.', 401);
      repo.credential(user.id, hash, false, null, clock());
      repo.revoke(user.id, user.sessionId);
      repo.invalidateChallenges(user.id);
      success(user.login, context);
      audit('password_changed', user.id, user.id, context);
      return rotate(user);
    });
  }
  async function reauthenticate(user, data, context) {
    attempt(user.login, context);
    const current = repo.user(user.id), valid = await security.verify(data.password, current.password);
    let result;
    if (valid) database.tx(() => {
      const fresh = repo.user(user.id);
      if (fresh.password !== current.password || !fresh.active || !repo.sessionId(user.sessionId)) return;
      live(user);
      if (fresh.role === 'admin' && fresh.email) {
        if (!verifyEmail(fresh, data.challenge, data.code, 'reauth-email', context, user.sessionId)) return;
      } else if (fresh.role === 'admin' && fresh.totp_enabled && !verifySecond(fresh, data.code)) return;
      success(user.login, context);
      audit('identity_confirmed', user.id, user.id, context);
      result = rotate(user);
    });
    if (!result) { failure(user.login, context, 'identity_failed', user.id); throw new Problem('Não foi possível confirmar sua identidade. Confira a senha e o código atual.'); }
    return result;
  }
  function startEnrollment(user) {
    admin(user);
    check(!user.must_change_password, 'Defina sua senha pessoal primeiro.', 403);
    check(!repo.user(user.id).email && !repo.user(user.id).totp_enabled, 'A autenticação adicional já está ativa.', 409);
    recent(user);
    const raw = security.token(), secret = security.mfaSecret();
    database.tx(() => {
      repo.invalidateChallenges(user.id);
      repo.saveChallenge({ hash: security.digest(raw), user: user.id, kind: 'enrollment', secret: security.encrypt(secret),
        expires: clock() + 600000, version: repo.user(user.id).password_changed });
    });
    return { enrollment: raw, secret, uri: security.mfaUri(secret, user.login), expires: clock() + 600000 };
  }
  function recovery(user) {
    const codes = security.recoveryCodes();
    repo.clearRecovery(user.id);
    for (const code of codes) repo.addRecovery(user.id, security.digest(normalizeRecovery(code)));
    return codes;
  }
  function confirmEnrollment(user, data, context) {
    admin(user); recent(user); attempt(user.login, context);
    const hash = security.digest(String(data.enrollment)), candidate = repo.challenge(hash);
    check(candidate && candidate.user_id === user.id && candidate.kind === 'enrollment' && candidate.expires > clock(),
      'Configuração expirada. Inicie novamente.', 409);
    const counter = security.mfaCounter(security.decrypt(candidate.secret), data.code, clock());
    if (counter === null) {
      failure(user.login, context, 'mfa_enrollment_failed', user.id);
      throw new Problem('Código inválido. Confira o aplicativo autenticador.');
    }
    return database.tx(() => {
      live(user);
      const c = repo.challenge(hash), current = repo.user(user.id);
      check(c && c.user_id === user.id && c.kind === 'enrollment' && c.expires > clock() &&
        c.password_version === current.password_changed && !current.totp_enabled && repo.sessionId(user.sessionId),
        'Configuração expirada. Inicie novamente.', 409);
      repo.enableMfa(user.id, c.secret, counter);
      repo.deleteChallenge(hash);
      repo.revoke(user.id, user.sessionId);
      const codes = recovery(user);
      success(user.login, context);
      audit('mfa_enabled', user.id, user.id, context);
      return { ...rotate(user), recovery_codes: codes, browserToken: rememberBrowser(user.id, context) };
    });
  }
  function regenerateRecovery(user, context) {
    admin(user); access(user); recent(user);
    return database.tx(() => {
      check(repo.user(user.id).totp_enabled || repo.user(user.id).email, 'Ative a autenticação adicional primeiro.');
      const codes = recovery(user);
      audit('recovery_codes_regenerated', user.id, user.id, context);
      return { recovery_codes: codes };
    });
  }
  async function recoverAdmin(data, context) {
    attempt(data.login, context);
    const user = repo.login(String(data.login || '').trim().toLowerCase()), code = normalizeRecovery(data.code);
    validatePassword(data.newPassword);
    const hash = await security.protect(data.newPassword);
    let recovered = false;
    database.tx(() => {
      if (!user || user.role !== 'admin' || user.active !== 1 || !/^[a-f0-9]{24}$/.test(code) ||
        !repo.useRecovery(user.id, security.digest(code), clock())) return;
      repo.credential(user.id, hash, false, null, clock());
      repo.disableMfa(user.id);
      repo.clearRecovery(user.id);
      repo.revoke(user.id);
      repo.invalidateChallenges(user.id);
      audit('admin_recovered', user.id, user.id, context);
      recovered = true;
    });
    if (!recovered) { failure(data.login, context, 'recovery_failed'); throw new Problem('Não foi possível recuperar a conta com os dados informados.', 401); }
    success(user.login, context);
    return {};
  }
  async function resetStaff(user, id, data, context, key) {
    admin(user); access(user); recent(user);
    const signature = security.digest(JSON.stringify(['resetStaff', id, data]));
    function previous() {
      if (key === undefined) return null;
      check(typeof key === 'string' && /^[a-zA-Z0-9-]{16,80}$/.test(key), 'Identificador de operação inválido.');
      const saved = repo.operation(user.id, key);
      if (!saved) return null;
      check(saved.signature === signature, 'Operação já utilizada.', 409);
      return JSON.parse(saved.result);
    }
    const saved = previous();
    if (saved) return saved;
    const target = repo.user(integer(id));
    check(target?.active === 1 && target.role === 'staff', 'Funcionário indisponível.', 404);
    validatePassword(data.password);
    const hash = await security.protect(data.password);
    return database.tx(() => {
      recent(live(user));
      const saved = previous();
      if (saved) return saved;
      const current = repo.user(id);
      check(current?.active === 1 && current.role === 'staff', 'Funcionário indisponível.', 409);
      repo.credential(id, hash, true, clock() + 3600000, clock());
      repo.revoke(id); repo.invalidateChallenges(id);
      audit('temporary_password_reset', user.id, id, context);
      const result = { user: publicUser(repo.user(id)), expires: clock() + 3600000 };
      if (key !== undefined) repo.remember(user.id, key, signature, result);
      return result;
    });
  }
  function listSessions(user) {
    return repo.sessions(user.id, user.role === 'admin').filter((s) => s.expires > clock() &&
      s.last_activity + idle(repo.user(s.user_id).role) > clock()).map((s) => ({ ...s,
      current: s.id === user.sessionId, idle_expires: s.last_activity + idle(repo.user(s.user_id).role) }));
  }
  function revokeSession(user, id, context) {
    return database.tx(() => {
      const target = repo.sessionId(field(id, 'sessão', 64));
      check(target && (target.user_id === user.id || user.role === 'admin'), 'Sessão indisponível.', 404);
      if (target.user_id !== user.id) recent(user);
      repo.forgetBrowser(target.user_id, target.device);
      repo.deleteSession(id);
      audit('session_revoked', user.id, target.user_id, context);
      return { current: id === user.sessionId };
    });
  }
  function revokeOthers(user, context) {
    return database.tx(() => {
      recent(live(user));
      repo.forgetOtherBrowsers(user.id, repo.sessionId(user.sessionId).device);
      repo.revoke(user.id, user.sessionId);
      audit('other_sessions_revoked', user.id, user.id, context);
      return {};
    });
  }
  function logout(raw, context = {}) {
    const s = repo.session(security.digest(raw));
    if (s) { repo.deleteSession(s.id); audit('logout', s.user_id, s.user_id, context); }
  }
  return { login, completeLogin, issue, session, live, logout, access, recent, audit, changePassword,
    requestPasswordReset, validatePasswordReset, resetPassword, updateStaffEmail,
    reauthenticate, requestEmailConfirmation, startEnrollment, confirmEnrollment, regenerateRecovery, recoverAdmin, resetStaff,
    activity: (user) => { const current = live(user); repo.activity(current.sessionId, clock());
      return { expires: current.sessionExpires, idle_expires: clock() + idle(current.role) }; },
    account: (user) => ({ user: publicUser(repo.user(user.id)), recovery_remaining: repo.recoveryCount(user.id),
      session_id: user.sessionId, expires: user.sessionExpires, idle_expires: user.idleExpires,
      idle_minutes: idle(user.role) / 60000, lifetime_hours: lifetime / 3600000 }),
    listSessions, revokeSession, revokeOthers,
    auditLog: (user, before = Number.MAX_SAFE_INTEGER) => { admin(user); return repo.events(integer(before, 1, Number.MAX_SAFE_INTEGER), 50); },
    cleanup: () => repo.cleanup(clock()),
    csrf: security.csrf, equal: security.equal,
  };
}
