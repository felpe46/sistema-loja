import { defaultDispatchMessage, dispatchMessage, dispatchNotification } from '../domain/delivery.mjs';
import { admin, check, field, integer, notes, Problem } from '../domain/validation.mjs';
export function createOrders(repository, products, delivery, settings) {
  function summary(id) {
    const order = repository.summary(integer(id));
    check(order, 'Pedido não encontrado.', 404);
    return order;
  }
  function detail(id, user) {
    const order = summary(id);
    check(
      order.status === 'open' ||
        order.status === 'closed' ||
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
  function dispatchPreview(id, user) {
    const order = detail(id, user);
    check(order.order_type === 'delivery', 'Este pedido é para atendimento no local.');
    check(order.status === 'open' || !!order.dispatched_at, 'Este delivery já foi encerrado.', 409);
    if (order.dispatched_at) return dispatchMessage(order, order.dispatch_message);
    return dispatchNotification(order, settings.get('delivery_dispatch_message') || defaultDispatchMessage);
  }
  function addItems(id, items) {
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
      repository.addLine(id, product.id, product.name, product.price, qty, notes(item.notes));
    }
  }
  function execute(action, data, user, day, now) {
    if (action === 'open') {
      const type = data.order_type ?? 'local';
      check(['local', 'delivery', 'salao'].includes(type), 'Tipo de pedido inválido.');
      const phone = type === 'delivery' ? field(data.delivery_phone, 'telefone', 40) : '';
      const phoneKey = phone.replace(/\D/g, '');
      if (type === 'delivery') check(/^\d{10,11}$/.test(phoneKey), 'Informe um telefone com DDD válido.');
      const paymentMethod = type === 'delivery' ? data.delivery_payment_method : '';
      if (type === 'delivery') check(['Dinheiro', 'Pix', 'Cartão'].includes(paymentMethod), 'Selecione a forma de pagamento do delivery.');
      const change = paymentMethod === 'Dinheiro' ? integer(data.delivery_change ?? 0, 0) : 0;
      if (paymentMethod !== 'Dinheiro') check(data.delivery_change === undefined || data.delivery_change === 0,
        'Troco disponível apenas para delivery em dinheiro.');
      let address = '', number = '', complement = '', neighborhood = '', fee = 0;
      let areaId = null;
      if (type === 'delivery') {
        const area = delivery.neighborhood(integer(data.neighborhood_id));
        check(area, 'Selecione um bairro cadastrado.', 400);
        areaId = area.id;
        if (data.delivery_fee !== undefined)
          check(data.delivery_fee === area.delivery_fee, 'A taxa de entrega mudou. Confira o novo valor.', 409);
        fee = area.delivery_fee;
        if (data.delivery_address !== undefined) {
          address = field(data.delivery_address, 'endereço', 250);
        } else {
          const street = delivery.street(integer(data.street_id));
          check(street && street.neighborhood_id === area.id, 'Selecione uma rua cadastrada.', 400);
          address = street.name;
        }
        neighborhood = area.name;
        number = field(data.delivery_number, 'número', 40);
        check(typeof (data.delivery_complement ?? '') === 'string' && (data.delivery_complement ?? '').length <= 250, 'Confira o complemento.');
        complement = (data.delivery_complement ?? '').trim();
      }
      const customer = field(data.customer, 'nome do cliente');
      const id = repository.create(customer, user.id, now, day, type, phone, address, number, complement, neighborhood, fee, paymentMethod, change);
      addItems(id, data.items);
      if (type === 'delivery') delivery.saveCustomer({
        phone: phoneKey, name: customer, neighborhood_id: areaId, neighborhood,
        address, number, complement,
      });
      return { id, order_number: repository.summary(id).order_number };
    }
    const order = summary(data.id);
    const log = (description, reason = null) =>
      repository.log(order.id, user.id, now, description, reason);
    if (action === 'dispatch') {
      check(order.order_type === 'delivery', 'Somente pedidos de delivery podem ser despachados.');
      check(order.status === 'open', 'Este pedido já foi encerrado ou despachado.', 409);
      check(data.version === order.version, 'O pedido mudou. Confira os dados novamente.', 409);
      check(order.total > 0 && repository.lines(order.id).length > 0, 'Adicione itens antes de despachar.');
      check(data.message === undefined, 'Atualize a página para despachar sem WhatsApp.', 409);
      const notification = dispatchNotification(order, settings.get('delivery_dispatch_message') || defaultDispatchMessage);
      repository.dispatch(order.id, notification.message, now, day);
      log('Pedido de delivery despachado');
      return { id: order.id, order_number: order.order_number, status: 'closed', ...notification };
    }
    if (action === 'deleteOrder') {
      admin(user);
      check(order.status !== 'deleted', 'Este pedido já foi excluído.', 409);
      check(data.version === order.version, 'O pedido mudou. Confira os dados novamente.', 409);
      field(data.reason, 'motivo da exclusão', 250);
      repository.purge(order.id);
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
        order.status === 'open' || (order.status === 'closed' &&
          (user.role === 'admin' || (order.order_type === 'salao' && action === 'add'))),
        'Este pedido já foi encerrado.',
        409,
      );
      check(!order.dispatched_at, 'Este delivery já foi despachado.', 409);
      if (action === 'setDeliveryChange') {
        check(order.order_type === 'delivery' && order.delivery_payment_method === 'Dinheiro',
          'Troco disponível apenas para delivery em dinheiro.');
        check(order.status === 'open', 'Este pedido já foi encerrado ou despachado.', 409);
        check(data.version === order.version, 'O pedido mudou. Confira os dados novamente.', 409);
        const change = integer(data.delivery_change, 0);
        repository.setDeliveryChange(order.id, change);
        log('Troco alterado de ' + order.delivery_change + ' para ' + change + ' centavos');
      } else if (action === 'editOrder') {
        admin(user);
        check(data.version === order.version, 'O pedido mudou. Confira os dados novamente.', 409);
        const name = field(data.customer, 'nome do cliente');
        repository.rename(order.id, name);
        log('Nome do cliente alterado de ' + order.customer + ' para ' + name);
      } else if (action === 'add') {
        if (order.order_type === 'salao' && data.opened !== undefined)
          check(data.opened === order.opened, 'O pedido foi substituído. Abra a comanda atual.', 409);
        addItems(order.id, data.items);
        log('Produtos adicionados ao pedido');
      } else if (action === 'editLine' || action === 'reduce') {
        check(data.version === order.version, 'O pedido mudou. Confira os itens novamente.', 409);
        const line = repository.line(integer(data.line), order.id);
        check(line, 'Item indisponível.', 409);
        const qty =
          action === 'reduce' ? line.qty - integer(data.qty, 1, line.qty) : integer(data.qty, 0, 999);
        const observation = action === 'reduce' ? line.notes : notes(data.notes);
        const newTotal = order.total + (qty - line.qty) * line.price;
        check(
          (newTotal === order.delivery_fee ? 0 : newTotal) >= order.paid,
          'Estorne primeiro o valor que ultrapassa o novo total.',
        );
        const reason =
          qty < line.qty && repository.hasPayment(order.id) ? field(data.reason, 'motivo', 250) : null;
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
        check(order.order_type !== 'delivery', 'Pedidos de delivery são finalizados pelo botão Despachar.');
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
    const status = current.total === 0 ? 'cancelled'
      : current.order_type === 'delivery' ? (order.status === 'closed' ? 'closed' : 'open')
        : current.balance === 0 ? 'closed' : 'open';
    repository.status(
      order.id,
      status,
      status === 'open' ? null : order.status === status ? order.finished : now,
      status === 'open' ? null : order.status === status ? order.finish_day : day,
    );
    return { id: order.id, status };
  }
  return { detail, dispatchPreview, execute, list: repository.open, completed: repository.completed,
    dispatched: repository.dispatched };
}
