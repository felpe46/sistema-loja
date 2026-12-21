import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { httpFixture, temporary } from './http-fixture.mjs';

async function deliveryFixture(t) {
  const f = await httpFixture(t), admin = await f.setup();
  await f.json('/staff', 'POST', { name: 'Atendente', login: 'staff', password: temporary, email: 'staff@example.com' }, admin);
  const staff = await f.signIn('staff');
  await f.json('/products', 'POST', { name: 'Suco', category: 'Bebidas', price: 1000 }, admin);
  const [product] = await f.json('/products', 'GET', undefined, admin);
  const area = await f.json('/delivery-neighborhoods', 'POST', { name: 'Centro', delivery_fee: 400 }, admin);
  const data = { customer: 'Ana & João {pedido}', order_type: 'delivery', delivery_payment_method: 'Pix', delivery_phone: '(82) 99999-9999',
    neighborhood_id: area.id, delivery_address: 'Rua A', delivery_number: '10',
    delivery_complement: 'Casa azul', items: [{ product: product.id, price: 1000, qty: 1 }] };
  const order = await f.json('/orders', 'POST', data, staff);
  return { ...f, admin, staff, order, product, orderData: data };
}

test('painel exige sessão, reduz respostas repetidas e atualiza as duas listas entre atendentes', async (t) => {
  const f = await deliveryFixture(t);
  const route = '/orders/board';
  assert.equal((await f.request(route)).status, 401);
  const first = await f.request(route, 'GET', undefined, f.staff);
  assert.equal(first.headers.get('cache-control'), 'no-store');
  const board = await first.json();
  assert.deepEqual(Object.keys(board).sort(), ['day', 'dispatched', 'orders', 'revision']);
  assert.deepEqual(board.orders.map((o) => o.id), [f.order.id]);
  assert.equal(board.orders[0].total, 1400);
  assert.deepEqual(board.dispatched, []);
  const next = route + '?since=' + board.revision;
  assert.deepEqual(await f.json(next, 'GET', undefined, f.staff), { unchanged: true });
  await f.json('/orders/' + f.order.id + '/dispatch', 'POST', { version: 0 }, f.admin);
  const updated = await f.json(next, 'GET', undefined, f.staff);
  assert.notEqual(updated.revision, board.revision);
  assert.deepEqual(updated.orders, []);
  assert.deepEqual(updated.dispatched.map((o) => o.id), [f.order.id]);
  assert.equal(updated.dispatched[0].delivery_phone, undefined);
  assert.equal(updated.dispatched[0].dispatch_message, undefined);
  const pickup = await f.json('/orders', 'POST', { customer: 'Balcão', items: f.orderData.items }, f.admin);
  const after = await f.json(route + '?since=' + updated.revision, 'GET', undefined, f.staff);
  assert.deepEqual(after.orders.map((o) => o.id), [pickup.id]);
  assert.equal(after.orders[0].balance, 1000);
});

test('delivery é despachado sem saldo pendente e produz mensagem personalizada para o telefone correto', async (t) => {
  const f = await deliveryFixture(t);
  const template = 'Olá, {cliente}! Pedido #{pedido} despachado para {endereco}. Total {valor}.';
  assert.equal((await f.request('/delivery-settings', 'PATCH', { dispatch_message: template }, f.staff)).status, 403);
  await f.json('/delivery-settings', 'PATCH', { dispatch_message: template }, f.admin);
  const preview = await f.json('/orders/' + f.order.id + '/dispatch', 'GET', undefined, f.staff);
  const link = new URL(preview.whatsapp_url);
  assert.equal(link.hostname, 'wa.me');
  assert.equal(link.pathname, '/5582999999999');
  assert.equal(link.searchParams.get('text'), preview.message);
  assert.match(preview.message, /Ana & João/);
  assert.match(preview.message, /Rua A, 10, Casa azul, Centro/);
  assert.match(preview.message, /R\$\s*14,00/);
  let order = await f.json('/orders/' + f.order.id, 'GET', undefined, f.staff);
  assert.equal(order.status, 'open');
  assert.equal(order.balance, 0);
  const data = { version: order.version };
  const key = { 'Idempotency-Key': 'despacho-seguro-0001' };
  const dispatched = await f.json('/orders/' + f.order.id + '/dispatch', 'POST', data, f.staff, key);
  assert.equal(dispatched.status, 'closed');
  assert.equal(dispatched.message, preview.message);
  assert.deepEqual(await f.json('/orders/' + f.order.id + '/dispatch', 'POST', data, f.staff, key), dispatched);
  order = await f.json('/orders/' + f.order.id, 'GET', undefined, f.staff);
  assert.ok(order.dispatched_at);
  assert.equal(order.dispatch_message, preview.message);
  assert.equal(order.dispatch_whatsapp_url, undefined);
  assert.equal(order.payments.length, 0);
  assert.equal(order.changes.filter((event) => event.description === 'Pedido de delivery despachado').length, 1);
  assert.equal((await f.json('/state', 'GET', undefined, f.staff)).orders.some((item) => item.id === order.id), false);
  assert.ok((await f.json('/orders?status=closed', 'GET', undefined, f.staff)).some((item) => item.id === order.id));
  assert.deepEqual((await f.json('/orders?status=dispatched', 'GET', undefined, f.staff)).map((item) => item.id), [order.id]);
  await f.json('/delivery-settings', 'PATCH', { dispatch_message: 'Mensagem nova para {cliente}' }, f.admin);
  assert.equal((await f.json('/orders/' + order.id + '/dispatch', 'GET', undefined, f.staff)).message, preview.message);
  assert.equal((await f.request('/orders/' + order.id + '/dispatch', 'POST', data, f.admin)).status, 409);
  assert.equal((await f.request('/orders/' + order.id + '/items', 'POST',
    { items: f.orderData.items }, f.admin)).status, 409);
});

test('despacho verifica permissão, tipo de pedido, versão e mensagem antes da finalização', async (t) => {
  const f = await deliveryFixture(t);
  const route = '/orders/' + f.order.id + '/dispatch';
  assert.equal((await f.request(route, 'POST', { version: 0 })).status, 401);
  assert.equal((await f.request(route, 'POST', { version: 999 }, f.staff)).status, 409);
  const preview = await f.json(route, 'GET', undefined, f.staff);
  await f.json('/delivery-settings', 'PATCH', { dispatch_message: 'Pedido {pedido} saiu!' }, f.admin);
  assert.equal((await f.request(route, 'POST', { version: 0, message: preview.message }, f.staff)).status, 409);
  assert.match((await (await f.request(route, 'POST', { version: 0, message: 'Pedido {pedido} saiu!' }, f.staff)).json()).error,
    /Atualize a página/);
  assert.equal((await f.json('/orders/' + f.order.id, 'GET', undefined, f.staff)).status, 'open');
  const local = await f.json('/orders', 'POST', { customer: 'Balcão', items: f.orderData.items }, f.staff);
  assert.equal((await f.request('/orders/' + local.id + '/dispatch', 'POST', { version: 0 }, f.staff)).status, 400);
  assert.equal((await f.request('/orders/' + f.order.id + '/payments', 'POST',
    { method: 'Pix', amount: 1400, balance: 0 }, f.staff)).status, 400);
  for (const dispatch_message of ['', 'a'.repeat(1001)])
    assert.equal((await f.request('/delivery-settings', 'PATCH', { dispatch_message }, f.admin)).status, 400);
});

test('despachos concorrentes finalizam o delivery uma vez', async (t) => {
  const f = await deliveryFixture(t), route = '/orders/' + f.order.id + '/dispatch';
  const [first, second] = await Promise.all([
    f.request(route, 'POST', { version: 0 }, f.admin),
    f.request(route, 'POST', { version: 0 }, f.staff),
  ]);
  assert.deepEqual([first.status, second.status].sort(), [200, 409]);
  const order = await f.json('/orders/' + f.order.id, 'GET', undefined, f.staff);
  assert.equal(order.version, 1);
  assert.equal(order.changes.filter((event) => event.description === 'Pedido de delivery despachado').length, 1);
});

test('delivery exige pagamento válido, persiste a escolha e não registra recebimento pela escolha', async (t) => {
  const f = await deliveryFixture(t);
  for (const method of [undefined, '', 'Boleto', 'pix', 1, null]) {
    const response = await f.request('/orders', 'POST', { ...f.orderData, delivery_payment_method: method }, f.staff);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /forma de pagamento/);
  }
  assert.equal((await f.json('/state', 'GET', undefined, f.staff)).orders.length, 1);
  for (const method of ['Dinheiro', 'Pix', 'Cartão']) {
    const created = await f.json('/orders', 'POST', { ...f.orderData, delivery_payment_method: method }, f.staff);
    const order = await f.json('/orders/' + created.id, 'GET', undefined, f.staff);
    assert.equal(order.delivery_payment_method, method);
    assert.equal(order.total, 1400);
    assert.equal(order.paid, 0);
    assert.equal(order.payments.length, 0);
    assert.equal(order.status, 'open');
    const db = new DatabaseSync(path.join(f.data, 'comanda.sqlite'));
    try { assert.equal(db.prepare('SELECT delivery_payment_method FROM orders WHERE id=?').get(created.id).delivery_payment_method, method); }
    finally { db.close(); }
  }
  const local = await f.json('/orders', 'POST', { customer: 'Balcão', items: f.orderData.items }, f.staff);
  assert.equal((await f.json('/orders/' + local.id, 'GET', undefined, f.staff)).delivery_payment_method, '');
});

test('troco é aceito somente no delivery em dinheiro e persiste após despacho', async (t) => {
  const f = await deliveryFixture(t);
  for (const change of [-1, 1.5, '500', 100000000]) {
    assert.equal((await f.request('/orders', 'POST', {
      ...f.orderData, delivery_payment_method: 'Dinheiro', delivery_change: change,
    }, f.staff)).status, 400);
  }
  for (const method of ['Pix', 'Cartão']) {
    assert.equal((await f.request('/orders', 'POST', {
      ...f.orderData, delivery_payment_method: method, delivery_change: 500,
    }, f.staff)).status, 400);
  }
  const created = await f.json('/orders', 'POST', {
    ...f.orderData, delivery_payment_method: 'Dinheiro', delivery_change: 500,
  }, f.staff);
  assert.equal((await f.json('/orders/' + created.id, 'GET', undefined, f.staff)).delivery_change, 500);
  assert.equal((await f.request('/orders/' + f.order.id + '/change', 'PATCH',
    { version: 0, delivery_change: 500 }, f.staff)).status, 400);
  await f.json('/orders/' + created.id + '/change', 'PATCH', { version: 0, delivery_change: 700 }, f.staff);
  const updated = await f.json('/orders/' + created.id, 'GET', undefined, f.staff);
  assert.equal(updated.delivery_change, 700);
  assert.equal(updated.version, 1);
  assert.equal((await f.request('/orders/' + created.id + '/change', 'PATCH',
    { version: 0, delivery_change: 300 }, f.staff)).status, 409);
  await f.json('/orders/' + created.id + '/dispatch', 'POST', { version: 1 }, f.staff);
  assert.equal((await f.json('/orders/' + created.id, 'GET', undefined, f.staff)).delivery_change, 700);
  assert.equal((await f.request('/orders/' + created.id + '/change', 'PATCH',
    { version: 2, delivery_change: 300 }, f.staff)).status, 409);
  assert.equal((await f.json('/orders/' + f.order.id, 'GET', undefined, f.staff)).delivery_change, 0);
});

test('exclusão permanente do delivery elimina seu cadastro de cliente e reutiliza o número', async (t) => {
  const f = await deliveryFixture(t);
  const phone = '82999999999';
  assert.ok((await f.json('/delivery-customer?phone=' + phone, 'GET', undefined, f.staff)).customer);
  const deleted = await f.json('/orders/' + f.order.id, 'DELETE', { version: 0, reason: 'Teste' }, f.admin);
  assert.equal(deleted.status, 'deleted');
  assert.equal((await f.request('/orders/' + f.order.id, 'GET', undefined, f.admin)).status, 404);
  assert.equal((await f.json('/delivery-customer?phone=' + phone, 'GET', undefined, f.staff)).customer, null);
  const replacement = await f.json('/orders', 'POST', { ...f.orderData, customer: 'Outro cliente' }, f.staff);
  assert.equal(replacement.id, f.order.id);
});

test('delivery preserva pagamentos antigos e o caixa mantém os recebimentos efetivamente registrados', async (t) => {
  const f = await deliveryFixture(t), state = await f.json('/state', 'GET', undefined, f.admin);
  const db = new DatabaseSync(path.join(f.data, 'comanda.sqlite'));
  try {
    db.prepare("INSERT INTO payments(order_id,user_id,day,at,method,amount) VALUES(?,?,?,?,?,?)")
      .run(f.order.id, 1, state.day, Date.now(), 'Pix', 500);
  } finally { db.close(); }
  await f.json('/orders/' + f.order.id + '/dispatch', 'POST', { version: 0 }, f.staff);
  const order = await f.json('/orders/' + f.order.id, 'GET', undefined, f.admin);
  assert.equal(order.paid, 500);
  assert.equal(order.total, 1400);
  assert.equal(order.balance, 0);
  const report = await f.json('/reports?period=' + state.day, 'GET', undefined, f.admin);
  assert.equal(report.days[0].total, 500);
  assert.deepEqual([report.sales.total, report.sales.cash, report.sales.pix, report.sales.card],
    [1400, 0, 1400, 0]);
  assert.equal(report.orders[0].total, 1400);
  assert.equal(report.orders[0].order_type, 'delivery');
  assert.equal(report.payments[0].order_type, 'delivery');
  await f.json('/orders/' + order.id + '/payments/' + order.payments[0].id + '/refund',
    'POST', { amount: 500, reason: 'Devolução' }, f.admin);
  assert.equal((await f.json('/orders/' + order.id, 'GET', undefined, f.admin)).status, 'closed');
});
