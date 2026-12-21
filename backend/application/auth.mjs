import { admin, check, field, integer } from '../domain/validation.mjs';
import { email as validateEmail } from '../domain/email.mjs';
import { password as validatePassword } from '../domain/password.mjs';
export const publicUser = (user) => {
  const emailMfa = user.role === 'admin' && !!user.email;
  const mfa = user.role === 'admin' && (emailMfa || !!(user.totp_enabled ?? user.mfa_enabled));
  return { id: user.id, name: user.name, login: user.login, role: user.role,
    ...(emailMfa ? { email: user.email } : {}),
    ...(emailMfa ? { mfa_method: 'email' } : {}),
    must_change_password: !!(user.must_change ?? user.must_change_password), mfa_enabled: mfa,
    needs_mfa_setup: user.role === 'admin' && !mfa };
};
export function createAuth(repository, security, clock, accounts) {
  function prepareUser(data, role) {
    const name = field(data.name, 'nome'), login = field(data.login, 'usuário', 40).toLowerCase();
    check(/^[a-z0-9._-]{2,40}$/.test(login), 'Use de 2 a 40 letras sem acento, números, pontos, hífens ou sublinhados no usuário.');
    const existing = repository.findLogin(login);
    if (existing) {
      check(role === 'staff' && existing.role === 'staff' && existing.active === 0, 'Esse usuário já está cadastrado.', 409);
      check(data.reactivate === true, 'Esse funcionário está inativo. Use Reativar na lista de usuários inativos.', 409);
    }
    const email = role === 'admin' ? validateEmail(data.email) : null;
    validatePassword(data.password);
    return security.protect(data.password).then((hash) => ({ name, login, role, email, existing: existing?.id, hash }));
  }
  function saveUser(prepared) {
    const { name, login, role, hash, email, existing } = prepared;
    const current = repository.findLogin(login);
    if (existing) {
      check(current?.id === existing && current.active === 0, 'O cadastro mudou. Confira os dados novamente.', 409);
      check(repository.reactivate(existing, hash), 'O cadastro mudou. Confira os dados novamente.', 409);
      repository.revoke(existing);
      accounts.invalidateChallenges(existing);
    } else check(!current, 'Esse usuário já está cadastrado.', 409);
    const id = existing || repository.add(name, login, hash, role);
    accounts.setEmail(id, email);
    accounts.credential(id, hash, role === 'staff', role === 'staff' ? clock() + 3600000 : null, clock());
    return { ...publicUser(accounts.user(id)), ...(existing ? { reactivated: true } : {}) };
  }
  function removeUser(data, user) {
    admin(user);
    const id = integer(data.id), target = repository.find(id);
    check(target, 'Funcionário não encontrado.', 404);
    check(target.role === 'staff', 'A conta administrativa não pode ser removida.', 403);
    check(repository.remove(id), 'Este funcionário já foi removido.', 409);
    repository.revoke(id);
    accounts.invalidateChallenges(id);
    return {};
  }
  async function login(data) {
    const user = repository.findLogin(String(data.login).trim().toLowerCase());
    const valid = await security.verify(data.password, user?.password);
    check(user && user.active === 1 && valid && (!user.temp_expires || user.temp_expires > clock()), 'Usuário ou senha incorretos.', 401);
    const fresh = accounts.user(user.id);
    check(fresh?.active === 1 && fresh.password === user.password &&
      (!fresh.temp_expires || fresh.temp_expires > clock()), 'Usuário ou senha incorretos.', 401);
    if (security.needsUpgrade(user.password)) {
      const hash = await security.protect(data.password);
      const current = accounts.user(user.id);
      check(current?.active === 1 && current.password === user.password, 'Usuário ou senha incorretos.', 401);
      repository.upgrade(user.id, hash);
    }
    return publicUser(accounts.user(user.id));
  }
  return { prepareUser, saveUser, removeUser, initialized: () => Boolean(repository.admin()), login };
}
