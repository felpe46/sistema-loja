import { admin, check, field, integer } from '../domain/validation.mjs';

export function createInventory(repository, clock) {
  function change(product, delta, user, order, reason) {
    const item = repository.find(product);
    check(item, 'Produto indisponível.', 404);
    if (!item.stock_enabled && delta < 0) return;
    check(item.stock + delta >= 0, 'Estoque insuficiente para ' + item.name + '.', 409);
    repository.move(product, delta, user.id, clock(), order, reason);
  }
  function configure(data, user) {
    admin(user);
    const product = integer(data.id),
      current = repository.find(product);
    check(current, 'Produto indisponível.', 404);
    check(typeof data.enabled === 'boolean', 'Informe se o estoque será controlado.');
    check(data.version === current.stock_version, 'O estoque mudou. Confira o saldo atual.', 409);
    const minimum = integer(data.minimum, 0),
      balance = integer(data.balance, 0);
    const reason = field(data.reason, 'motivo', 250);
    repository.configure(product, data.enabled, minimum);
    if (balance !== current.stock)
      repository.move(product, balance - current.stock, user.id, clock(), null, reason);
    else repository.record(product, 0, user.id, clock(), null, reason);
    return {};
  }
  function adjust(data, user) {
    admin(user);
    const product = integer(data.id),
      current = repository.find(product);
    check(current?.stock_enabled, 'Ative o controle de estoque deste produto.');
    const quantity = integer(data.qty),
      reason = field(data.reason, 'motivo', 250);
    check(['in', 'out'].includes(data.direction), 'Escolha entrada ou saída.');
    change(product, data.direction === 'in' ? quantity : -quantity, user, null, reason);
    return {};
  }
  function list(user) {
    admin(user);
    return { products: repository.list(), movements: repository.history() };
  }
  return { change, configure, adjust, list };
}
