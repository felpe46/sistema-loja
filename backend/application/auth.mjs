import { admin, check, field, integer } from '../domain/validation.mjs';
const publicUser = (user) => ({ id: user.id, name: user.name, login: user.login, role: user.role });
export function createAuth(repository, security, clock) {
  function addUser(data, role) {
    const name = field(data.name, 'nome'),
      login = field(data.login, 'usuário', 40).toLowerCase();
    check(
      /^[a-z0-9._-]{2,40}$/.test(login),
      'Use de 2 a 40 letras sem acento, números, pontos, hífens ou sublinhados no usuário.',
    );
    check(!repository.findLogin(login), 'Esse usuário já está cadastrado.', 409);
    check(
      typeof data.password === 'string' && data.password.length >= 8 && data.password.length <= 128,
      'Use uma senha de 8 a 128 caracteres.',
    );
    const id = repository.add(name, login, security.protect(data.password), role);
    return { id, name, login, role };
  }
  const initialized = () => Boolean(repository.admin());
  function removeUser(data, user) {
    admin(user);
    const id = integer(data.id),
      target = repository.find(id);
    check(target, 'Funcionário não encontrado.', 404);
    check(target.role === 'staff', 'A conta administrativa não pode ser removida.', 403);
    check(repository.remove(id), 'Este funcionário já foi removido.', 409);
    repository.revoke(id);
    return {};
  }
  function login(data) {
    const user = repository.findLogin(String(data.login).trim().toLowerCase());
    const valid = security.verify(data.password, user?.password);
    check(user && user.active === 1 && valid, 'Usuário ou senha incorretos.', 401);
    return publicUser(user);
  }
  function issue(id) {
    const token = security.token();
    repository.purge(clock());
    repository.issue(security.digest(token), id, clock() + 16 * 3600000);
    return token;
  }
  const session = (token) => repository.session(security.digest(token), clock());
  const logout = (token) => repository.logout(security.digest(token));
  return { addUser, removeUser, initialized, login, issue, session, logout };
}
