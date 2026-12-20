import { check } from '../domain/validation.mjs';
export async function securityRoutes({ req, url, user, store, context, body, json, authenticate, clearCookie }) {
  const account = store.account, path = url.pathname, method = req.method;
  if (method === 'GET' && path === '/api/security/account') { json(200, account.account(user)); return true; }
  if (method === 'GET' && path === '/api/security/sessions') { account.access(user); json(200, account.listSessions(user)); return true; }
  if (method === 'GET' && path === '/api/security/audit') {
    account.access(user); json(200, account.auditLog(user, Number(url.searchParams.get('before') || Number.MAX_SAFE_INTEGER))); return true;
  }
  if (method !== 'POST') return false;
  const routes = new Set(['/api/security/email/code', '/api/security/activity', '/api/security/password', '/api/security/reauth',
    '/api/security/mfa/enrollment', '/api/security/mfa/confirm', '/api/security/recovery-codes', '/api/security/sessions/revoke-others']);
  const email = path.match(/^\/api\/staff\/(\d+)\/email$/);
  const reset = path.match(/^\/api\/staff\/(\d+)\/password$/), revoke = path.match(/^\/api\/security\/sessions\/([a-f0-9]{32})\/revoke$/);
  if (!routes.has(path) && !reset && !revoke && !email) return false;
  const data = await body(req);
  user = account.live(user);
  if (path === '/api/security/email/code') { json(200, await account.requestEmailConfirmation(user, data, context)); return true; }
  if (path === '/api/security/activity') { json(200, account.activity(user)); return true; }
  if (path === '/api/security/password') { authenticate(await account.changePassword(user, data, context)); return true; }
  if (path === '/api/security/reauth') { authenticate(await account.reauthenticate(user, data, context)); return true; }
  if (path === '/api/security/mfa/enrollment') { json(200, account.startEnrollment(user)); return true; }
  if (path === '/api/security/mfa/confirm') { authenticate(account.confirmEnrollment(user, data, context)); return true; }
  account.access(user);
  if (path === '/api/security/recovery-codes') { json(200, account.regenerateRecovery(user, context)); return true; }
  if (path === '/api/security/sessions/revoke-others') { json(200, account.revokeOthers(user, context)); return true; }
  if (email) { json(200, account.updateStaffEmail(user, Number(email[1]), data, context)); return true; }
  if (reset) {
    check(req.headers['idempotency-key'], 'Identificador de operação inválido.');
    json(200, await account.resetStaff(user, Number(reset[1]), data, context, req.headers['idempotency-key'])); return true;
  }
  if (revoke) {
    const result = account.revokeSession(user, revoke[1], context);
    if (result.current) clearCookie();
    json(200, result); return true;
  }
  check(false, 'Operação indisponível.', 404);
}
