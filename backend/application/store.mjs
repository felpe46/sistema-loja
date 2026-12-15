import { admin, check } from '../domain/validation.mjs';
import { createAuth } from './auth.mjs';
import { createProducts } from './products.mjs';
import { createOrders } from './orders.mjs';
import { createBusinessDay } from './business-day.mjs';
import { dayKey } from '../domain/business-day.mjs';
export function createStore({ database, repositories, security, clock }) {
  const auth = createAuth(repositories.users, security, clock);
  const products = createProducts(repositories.products);
  const orders = createOrders(repositories.orders, repositories.products);
  const days = createBusinessDay(repositories.days, repositories.orders, clock);
  const tick = () => database.tx(() => days.active(clock()));
  const setup = (data) =>
    database.tx(() => {
      check(!auth.initialized(), 'A conta administrativa já existe.', 409);
      return auth.addUser(data, 'admin');
    });
  const state = (user) => {
    const day = tick();
    return {
      user,
      day,
      today: dayKey(new Date(clock())),
      canClose: days.canClose(day),
      products: products.list(),
      orders: orders.list(),
      staff: user.role === 'admin' ? repositories.users.list() : [],
    };
  };
  function mutate(user, key, action, data) {
    check(
      typeof key === 'string' && /^[a-zA-Z0-9-]{16,80}$/.test(key),
      'Identificador de operação inválido.',
    );
    return database.tx(() => {
      check(repositories.users.find(user.id)?.active === 1, 'Entre para continuar.', 401);
      const sign = security.digest(JSON.stringify([action, data]));
      const prior = repositories.requests.find(user.id, key);
      if (prior) {
        check(prior.signature === sign, 'Operação já utilizada.', 409);
        return JSON.parse(prior.result);
      }
      const now = clock(),
        day = days.active(now);
      let result;
      switch (action) {
        case 'staff':
          admin(user);
          result = auth.addUser(data, 'staff');
          break;
        case 'removeStaff':
          result = auth.removeUser(data, user);
          break;
        case 'product':
          result = products.save(data, user);
          break;
        case 'removeProduct':
          result = products.remove(data, user);
          break;
        case 'closeDay':
          result = days.close(data, user, day, now);
          break;
        default:
          result = orders.execute(action, data, user, day, now);
      }
      repositories.requests.save(user.id, key, sign, result);
      return result;
    });
  }
  tick();
  return {
    db: database.db,
    tick,
    setup,
    state,
    mutate,
    initialized: auth.initialized,
    login: auth.login,
    issue: auth.issue,
    session: auth.session,
    logout: auth.logout,
    detail: orders.detail,
    completed: orders.completed,
    report: days.report,
  };
}
