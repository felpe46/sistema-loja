import { randomUUID } from 'node:crypto';
import { defaultDispatchMessage, dispatchTemplate } from '../domain/delivery.mjs';
import { admin, check, field, integer } from '../domain/validation.mjs';
import { createAuth, publicUser } from './auth.mjs';
import { createAccountSecurity } from './account-security.mjs';
import { createProducts } from './products.mjs';
import { createOrders } from './orders.mjs';
import { createBusinessDay } from './business-day.mjs';
import { dayKey } from '../domain/business-day.mjs';
import { createPrintJobs } from '../infrastructure/print-jobs.mjs';
export function createStore({ database, repositories, securityRepository, security, clock, policy, sendEmail }) {
  const auth = createAuth(repositories.users, security, clock, securityRepository);
  const account = createAccountSecurity({ repository: securityRepository, auth, security, database, clock, policy, sendEmail });
  const products = createProducts(repositories.products);
  const orders = createOrders(repositories.orders, repositories.products, repositories.delivery, repositories.settings);
  const printing = createPrintJobs(database);
  const days = createBusinessDay(repositories.days, repositories.orders, clock);
  let currentDay, board;
  let revision = randomUUID();
  const listeners = new Set();
  function changed(day) {
    currentDay = day;
    board = undefined;
    revision = randomUUID();
    for (const notify of listeners) notify(revision);
  }
  function tick() {
    const day = database.tx(() => days.active(clock()));
    if (currentDay !== day) changed(day);
    return day;
  }
  const setup = (data, context = {}) => {
    check(!auth.initialized(), 'A conta administrativa já existe.', 409);
    return auth.prepareUser(data, 'admin').then((prepared) => database.tx(() => {
      check(!auth.initialized(), 'A conta administrativa já existe.', 409);
      const user = auth.saveUser(prepared);
      account.audit('account_created', user.id, user.id, context);
      return user;
    }));
  };
  const state = (user) => {
    const day = tick();
    return {
      user: publicUser(user),
      day,
      today: dayKey(new Date(clock())),
      canClose: days.canClose(day),
      products: products.list(),
      orders: orders.list(),
      staff: user.role === 'admin' ? repositories.users.list() : [],
    };
  };
  // O painel é comum aos atendentes desta loja. A virada do movimento também troca a revisão.
  function orderBoard(since) {
    const day = tick();
    if (!board || board.day !== day) {
      board = { day, revision, ...repositories.orders.board(day) };
    }
    return since === board.revision ? { unchanged: true } : board;
  }
  function replay(prior, signature) {
    check(prior.signature === signature, 'Operação já utilizada.', 409);
    const result = JSON.parse(prior.result);
    if (result.print_job) check(printing.exists(result.print_job), 'Este pedido foi excluído.', 409);
    return result;
  }
  function mutate(user, key, action, data, context = {}) {
    check(
      typeof key === 'string' && /^[a-zA-Z0-9-]{16,80}$/.test(key),
      'Identificador de operação inválido.',
    );
    check(repositories.users.find(user.id)?.active === 1, 'Entre para continuar.', 401);
    if (user.sessionId) {
      user = account.live(user);
      account.access(user);
      if (['staff', 'removeStaff', 'refund', 'closeDay'].includes(action)) account.recent(user);
    }
    if (action === 'staff') admin(user);
    const prior = repositories.requests.find(user.id, key);
    if (prior) return replay(prior, security.digest(JSON.stringify([action, data])));
    const prepared = action === 'staff' ? auth.prepareUser(data, 'staff') : null;
    const apply = (credentials) => {
      check(repositories.users.find(user.id)?.active === 1, 'Entre para continuar.', 401);
      if (user.sessionId) {
        user = account.live(user);
        account.access(user);
        if (['staff', 'removeStaff', 'refund', 'closeDay'].includes(action))
          account.recent(user);
      }
      const sign = security.digest(JSON.stringify([action, data]));
      const prior = repositories.requests.find(user.id, key);
      if (prior) return { result: replay(prior, sign) };
      const now = clock(),
        day = days.active(now);
      let result;
      switch (action) {
        case 'reprint': {
          const order = orders.detail(data.id, user);
          check(order.order_type === 'salao', 'Somente comandas do Salão usam a impressão automática.');
          const printJob = printing.copy(order.id, integer(data.job), user.id, now);
          check(printJob, 'Comanda não encontrada.', 404);
          result = { id: order.id, print_job: printJob };
          break;
        }
        case 'open':
        case 'add': {
          const before = action === 'add' && repositories.orders.summary(integer(data.id))?.order_type === 'salao'
            ? orders.detail(data.id, user) : null;
          result = orders.execute(action, data, user, day, now);
          if ((data.order_type === 'salao' && action === 'open') || before) {
            result.print_job = printing.enqueue(orders.detail(result.id, user), before, user.id, now);
          }
          break;
        }
        case 'saveDispatchMessage':
          admin(user);
          result = { dispatch_message: dispatchTemplate(data.dispatch_message) };
          repositories.settings.set('delivery_dispatch_message', result.dispatch_message);
          break;
        case 'saveNeighborhood': {
          admin(user);
          const name = field(data.name, 'bairro'), id = data.id ? integer(data.id) : null;
          const current = id ? repositories.delivery.neighborhood(id) : null;
          if (id) check(current, 'Bairro não encontrado.', 404);
          const fee = integer(data.delivery_fee ?? current?.delivery_fee ?? 0, 0, 99999999);
          const existing = repositories.delivery.neighborhoodByName(name);
          check(!existing || existing.id === id, 'Este bairro já está cadastrado.', 409);
          if (id) repositories.delivery.renameNeighborhood(id, name, fee);
          result = { id: id || repositories.delivery.addNeighborhood(name, fee) };
          break;
        }
        case 'removeNeighborhood': {
          admin(user);
          const id = integer(data.id);
          check(repositories.delivery.neighborhood(id), 'Bairro não encontrado.', 404);
          repositories.delivery.removeNeighborhood(id);
          result = {};
          break;
        }
        case 'saveStreet': {
          admin(user);
          const name = field(data.name, 'rua', 250), neighborhood = integer(data.neighborhood_id);
          const id = data.id ? integer(data.id) : null;
          check(repositories.delivery.neighborhood(neighborhood), 'Bairro não encontrado.', 404);
          if (id) check(repositories.delivery.street(id)?.neighborhood_id === neighborhood, 'Rua não encontrada.', 404);
          const existing = repositories.delivery.streetByName(neighborhood, name);
          check(!existing || existing.id === id, 'Esta rua já está cadastrada no bairro.', 409);
          if (id) repositories.delivery.renameStreet(id, name);
          result = { id: id || repositories.delivery.addStreet(neighborhood, name) };
          break;
        }
        case 'removeStreet': {
          admin(user);
          const id = integer(data.id);
          check(repositories.delivery.street(id), 'Rua não encontrada.', 404);
          repositories.delivery.removeStreet(id);
          result = {};
          break;
        }
        case 'staff':
          admin(user);
          result = auth.saveUser(credentials);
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
      if (action === 'staff') account.audit(result.reactivated ? 'account_reactivated' : 'account_created', user.id, result.id, context);
      if (action === 'removeStaff') account.audit('account_deactivated', user.id, data.id, context);
      if (['refund', 'deleteOrder', 'closeDay'].includes(action)) account.audit('sensitive_' + action, user.id, null, context);
      if (user.sessionId) account.activity(user);
      repositories.requests.save(user.id, key, sign, result);
      return { result, day: action === 'closeDay' ? repositories.days.current() : day };
    };
    const commit = (credentials) => {
      const { result, day } = database.tx(() => apply(credentials));
      // Só avisa após o COMMIT. Repetições idempotentes não alteram a revisão.
      if (day) changed(day);
      return result;
    };
    return prepared ? prepared.then(commit) : commit();
  }
  tick();
  return {
    db: database.db,
    tick,
    setup,
    state,
    orderBoard,
    get revision() { return revision; },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    mutate,
    printing,
    printJobs(id, user) {
      check(orders.detail(id, user).order_type === 'salao', 'Comanda indisponível.', 404);
      return printing.list(id);
    },
    initialized: auth.initialized,
    login: auth.login,
    issue: account.issue,
    session: (raw) => account.session(raw) || undefined,
    logout: account.logout,
    account,
    detail: orders.detail,
    completed: orders.completed,
    history: repositories.orders.history,
    dispatched: () => orders.dispatched(tick()),
    dispatchPreview: orders.dispatchPreview,
    deliverySettings: (user) => {
      admin(user);
      return { dispatch_message: repositories.settings.get('delivery_dispatch_message') || defaultDispatchMessage };
    },
    deliveryLocations: () => ({ neighborhoods: repositories.delivery.neighborhoods(), streets: repositories.delivery.streets() }),
    deliveryCustomer: (phone) => {
      const key = String(phone ?? '').replace(/\D/g, '');
      check(/^\d{10,11}$/.test(key), 'Informe um telefone com DDD válido.');
      return repositories.delivery.customer(key) ?? null;
    },
    staff: (user, status = 'active') => {
      admin(user);
      check(status === 'active' || status === 'inactive', 'Situação de funcionário inválida.');
      return repositories.users.list(status === 'active' ? 1 : 0);
    },
    report: days.report,
  };
}
