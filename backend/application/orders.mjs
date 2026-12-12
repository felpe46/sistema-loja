import { admin, check, field, integer, notes, Problem } from '../domain/validation.mjs';
export function createOrders(repository, products, inventory) {
  function summary(id) {
    const order = repository.summary(integer(id));
    check(order, 'Pedido não encontrado.', 404);
    return order;
  }
  function detail(id, user) {
    const order = summary(id);
    check(
      order.status === 'open' ||
        user.role === 'admin' ||
        order.creator === user.id ||
        repository.participated(id, user.id),
      'Pedido indisponível.',
      403,
    );
    return {
      ...order,
      lines: repository.lines(id),
      payments: repository.payments(id),
      changes: repository.changes(id),
    };
  }
  function addItems(id, items, user) {
    check(
      Array.isArray(items) && items.length > 0 && items.length <= 200,
      'Adicione pelo menos um produto ao pedido.',
    );
    for (const item of items) {
      const product = products.find(integer(item.product)),
        qty = integer(item.qty, 1, 999);
      check(
        product && product.price === item.price,
        'O cardápio mudou. Confira o preço antes de adicionar.',
        409,
      );
      inventory.change(product.id, -qty, user, id, 'Inclusão no pedido');
      repository.addLine(id, product.id, product.name, product.price, qty, notes(item.notes));
    }
  }
  function adjustStock(product, delta, user, order, reason) {
    const quantity =
      delta > 0 ? Math.min(delta, Math.max(0, repository.consumed(order, product))) : delta;
    if (quantity) inventory.change(product, quantity, user, order, reason);
  }
  function execute(action, data, user, day, now) {
    if (action === 'open') {
      const id = repository.create(field(data.customer, 'nome do cliente'), user.id, now);
      addItems(id, data.items, user);
      return { id };
    }
    const order = summary(data.id);
    const log = (description, reason = null) =>
      repository.log(order.id, user.id, now, description, reason);
    if (action === 'deleteOrder') {
      admin(user);
      check(order.status !== 'deleted', 'Este pedido já foi excluído.', 409);
      check(data.version === order.version, 'O pedido mudou. Confira os dados novamente.', 409);
      const reason = field(data.reason, 'motivo da exclusão', 250);
      for (const payment of repository.receipts(order.id)) {
        if (payment.remaining > 0)
          repository.addPayment(
            order.id,
            user.id,
            day,
            now,
            payment.method,
            -payment.remaining,
            payment.id,
            'Exclusão do pedido: ' + reason,
          );
      }
      for (const item of repository.consumed(order.id))
        inventory.change(item.product, item.qty, user, order.id, 'Exclusão do pedido');
      log('Pedido excluído e recebimentos estornados', reason);
      repository.status(order.id, 'deleted', now, day);
      return { id: order.id, status: 'deleted' };
    }
    if (action === 'refund') {
      admin(user);
      check(order.status !== 'deleted', 'Este pedido foi excluído.', 409);
      const payment = repository.payment(integer(data.payment), order.id);
      check(payment, 'Recebimento inválido.');
      repository.addPayment(
        order.id,
        user.id,
        day,
        now,
        payment.method,
        -integer(data.amount, 1, repository.remaining(payment.id)),
        payment.id,
        field(data.reason, 'motivo', 250),
      );
    } else {
      check(
        order.status === 'open' || (user.role === 'admin' && order.status === 'closed'),
        'Este pedido já foi encerrado.',
        409,
      );
      if (action === 'editOrder') {
        admin(user);
        check(data.version === order.version, 'O pedido mudou. Confira os dados novamente.', 409);
        const name = field(data.customer, 'nome do cliente');
        repository.rename(order.id, name);
        log('Nome do cliente alterado de ' + order.customer + ' para ' + name);
      } else if (action === 'add') {
        addItems(order.id, data.items, user);
        log('Produtos adicionados ao pedido');
      } else if (action === 'editLine' || action === 'reduce') {
        check(data.version === order.version, 'O pedido mudou. Confira os itens novamente.', 409);
        const line = repository.line(integer(data.line), order.id);
        check(line, 'Item indisponível.', 409);
        const qty =
          action === 'reduce' ? line.qty - integer(data.qty, 1, line.qty) : integer(data.qty, 0, 999);
        const observation = action === 'reduce' ? line.notes : notes(data.notes);
        check(
          order.total + (qty - line.qty) * line.price >= order.paid,
          'Estorne primeiro o valor que ultrapassa o novo total.',
        );
        const reason =
          qty < line.qty && repository.hasPayment(order.id) ? field(data.reason, 'motivo', 250) : null;
        adjustStock(
          line.product,
          line.qty - qty,
          user,
          order.id,
          action === 'reduce' ? 'Retirada do item' : 'Edição do item',
        );
        const same = repository.otherLine(line, observation);
        if (same) {
          repository.increaseLine(same.id, qty);
          repository.replaceLine(line.id, 0, line.notes);
        } else repository.replaceLine(line.id, qty, observation);
        log(
          line.name +
            ': quantidade de ' +
            line.qty +
            ' para ' +
            qty +
            '; observação de “' +
            line.notes +
            '” para “' +
            observation +
            '”',
          reason,
        );
      } else if (action === 'pay') {
        check(order.status === 'open', 'Este pedido já foi encerrado.', 409);
        check(
          data.balance === order.balance,
          'O saldo mudou. Confira o valor restante antes de receber.',
          409,
        );
        check(['Dinheiro', 'Pix', 'Cartão'].includes(data.method), 'Escolha a forma de pagamento.');
        repository.addPayment(
          order.id,
          user.id,
          day,
          now,
          data.method,
          integer(data.amount, 1, order.balance),
        );
      } else throw new Problem('Operação desconhecida.', 404);
    }
    const current = summary(order.id);
    const status = current.total === 0 ? 'cancelled' : current.balance === 0 ? 'closed' : 'open';
    repository.status(
      order.id,
      status,
      status === 'open' ? null : order.status === status ? order.finished : now,
      status === 'open' ? null : order.status === status ? order.finish_day : day,
    );
    return { id: order.id, status };
  }
  return { detail, execute, list: repository.open };
}
