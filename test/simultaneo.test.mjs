import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { httpFixture, password, temporary } from './http-fixture.mjs';

test('dois atendentes lançam itens simultaneamente, recebem uma vez e preservam histórico da equipe', { timeout: 30000 }, async (t) => {
  const { request, json, setup, signIn } = await httpFixture(t), admin = await setup();
  const act = (who, action, data, key = randomUUID()) => request('/action', 'POST', { action, data, key }, who);
  assert.equal((await act(admin, 'staff', { name: 'Atendente', login: 'staff', email: 'staff@example.com', password: temporary })).status, 200);
  const staff = await signIn('staff');
  assert.equal((await act(admin, 'product', { name: 'Café', category: 'Bebidas', price: 500 })).status, 200);
  const items = [{ product: 1, price: 500, qty: 1 }];
  const { id } = await (await act(staff, 'open', { customer: 'Ana', items })).json();
  const additions = await Promise.all([act(staff, 'add', { id, items }), act(admin, 'add', { id, items })]);
  assert.deepEqual(additions.map((r) => r.status), [200, 200]);
  const order = await json('/order?id=' + id, 'GET', undefined, admin);
  assert.equal(order.lines[0].qty, 3); assert.equal(order.balance, 1500);
  const receipts = await Promise.all([
    act(staff, 'pay', { id, method: 'Pix', balance: 1500, amount: 1500 }),
    act(admin, 'pay', { id, method: 'Dinheiro', balance: 1500, amount: 1500 }),
  ]);
  assert.deepEqual(receipts.map((r) => r.status).sort(), [200, 409]);
  const end = await json('/orders/' + id, 'GET', undefined, admin);
  assert.equal(end.balance, 0); assert.equal(end.payments.length, 1); assert.equal(end.status, 'closed');
  assert.equal((await request('/orders?status=closed')).status, 401);
  assert.deepEqual((await json('/orders?status=closed', 'GET', undefined, staff)).map((o) => o.id), [id]);
  assert.equal((await request('/orders?status=deleted', 'GET', undefined, staff)).status, 400);
  assert.equal((await request('/orders/history?pageSize=101', 'GET', undefined, staff)).status, 400);
  assert.equal((await request('/orders/history?page=0', 'GET', undefined, staff)).status, 400);
  assert.equal((await request('/orders/history?q=' + 'a'.repeat(81), 'GET', undefined, staff)).status, 400);
  assert.equal((await request('/orders/history')).status, 401);
  const history = await json('/orders/history?q=ana&page=1&pageSize=1', 'GET', undefined, staff);
  assert.equal(history.total, 1);
  assert.equal(history.items[0].id, id);
  assert.equal((await request('/orders?status=open&status=closed', 'GET', undefined, staff)).status, 400);
  assert.equal((await request('/order?id=1&id=2', 'GET', undefined, staff)).status, 400);
  assert.equal((await request('/reports?period=2026-03', 'GET', undefined, staff)).status, 403);
  const movement = await json('/state', 'GET', undefined, admin);
  assert.equal(movement.user.sessionId, undefined);
  assert.equal(movement.user.mfa_enabled, true);
  assert.deepEqual(await json(`/reports?from=${movement.day}&to=${movement.day}`, 'GET', undefined, admin),
    await json('/reports?period=' + movement.day, 'GET', undefined, admin));
  const range = await json('/reports?from=' + movement.today + '&to=' + movement.today, 'GET', undefined, admin);
  assert.equal(range.orders[0].id, id); assert.equal(range.payments.length, 1);
  for (const query of ['period=2099-12-31', 'period=2099-12', 'from=2000-01-01&to=2099-12-31',
    'from=2026-03-31', 'from=2026-03-31&to=2026-03-30', 'period=2026-03&from=2026-03-01&to=2026-03-31'])
    assert.equal((await request('/reports?' + query, 'GET', undefined, admin)).status, 400);
  const remove = (id, actor, key = randomUUID(), body = {}) => request('/staff/' + id, 'DELETE', body, actor, { 'Idempotency-Key': key });
  assert.equal((await remove(2, staff)).status, 403);
  assert.equal((await remove(1, admin)).status, 403);
  assert.equal((await remove('invalido', admin, randomUUID(), { id: 2 })).status, 400);
  const key = randomUUID();
  assert.equal((await remove(2, admin, key)).status, 200);
  assert.equal((await remove(2, admin, key)).status, 200);
  assert.equal((await remove(2, admin)).status, 409);
  assert.equal((await request('/orders', 'GET', undefined, staff)).status, 401);
  assert.equal((await json('/session', 'GET', undefined, staff)).user, null);
  assert.equal((await request('/login', 'POST', { login: 'staff', password })).status, 401);
  assert.equal((await json('/staff', 'GET', undefined, admin)).length, 1);
  const removed = await json('/staff?status=inactive', 'GET', undefined, admin);
  assert.equal(removed[0].id, 2); assert.equal(removed[0].password, undefined);
  const preserved = await json('/orders/' + id, 'GET', undefined, admin);
  assert.equal(preserved.creator_name, 'Atendente'); assert.deepEqual(preserved.payments, end.payments);
  const reactivation = await act(admin, 'staff', { name: 'Outro nome', login: 'staff', email: 'staff@example.com', password: temporary, reactivate: true });
  assert.equal(reactivation.status, 200);
  const reactivated = await reactivation.json();
  assert.equal(reactivated.id, 2); assert.equal(reactivated.name, 'Atendente'); assert.equal(reactivated.reactivated, true);
  assert.equal((await request('/orders', 'GET', undefined, staff)).status, 401);
  const fresh = await signIn('staff');
  assert.equal((await request('/orders', 'GET', undefined, fresh)).status, 200);
  assert.equal((await request('/staff?status=inactive', 'GET', undefined, fresh)).status, 403);
});

test('API protege CSRF, conta restrita e recursos sem estoque', { timeout: 30000 }, async (t) => {
  const { request, json, setup, actor } = await httpFixture(t), admin = await setup();
  assert.equal((await request('/products', 'POST', { name: 'Erro' }, admin, { 'X-CSRF-Token': '' })).status, 403);
  assert.equal((await request('/products', 'POST', { name: 'Erro' }, admin, { Origin: 'https://outro.local' })).status, 403);
  await json('/staff', 'POST', { name: 'Maria', login: 'maria', email: 'maria@example.com', password: temporary }, admin);
  const restricted = actor(); await json('/login', 'POST', { login: 'maria', email: 'maria@example.com', password: temporary }, restricted);
  const blocked = await request('/orders', 'GET', undefined, restricted);
  assert.equal(blocked.status, 403); assert.equal((await blocked.json()).code, 'PASSWORD_CHANGE_REQUIRED');
  assert.equal((await request('/security/audit', 'GET', undefined, restricted)).status, 403);
  assert.equal((await request('/action', 'POST', { key: randomUUID(), action: 'open', data: {} }, restricted)).status, 403);
  await json('/products', 'POST', { name: 'Suco', category: 'Bebidas', price: 1000 }, admin);
  const body = { customer: 'Ana', items: [{ product: 1, price: 1000, qty: 1, notes: 'Sem gelo' }] };
  const results = await Promise.all([request('/orders', 'POST', body, admin), request('/orders', 'POST', { ...body, customer: 'João' }, admin)]);
  assert.deepEqual(results.map((r) => r.status), [200, 200]);
  const state = await json('/state', 'GET', undefined, admin);
  assert.deepEqual(state.products, [{ id: 1, name: 'Suco', category: 'Bebidas', price: 1000 }]);
  assert.equal(state.orders.length, 2);
  const order = state.orders[0], key = randomUUID(), remove = { version: order.version, reason: 'Cliente desistiu' };
  await json('/orders/' + order.id, 'DELETE', remove, admin, { 'Idempotency-Key': key });
  await json('/orders/' + order.id, 'DELETE', remove, admin, { 'Idempotency-Key': key });
  assert.equal((await json('/orders', 'GET', undefined, admin)).length, 1);
  assert.equal((await request('/orders/' + order.id, 'GET', undefined, admin)).status, 404);
  assert.equal((await request('/inventory', 'GET', undefined, admin)).status, 404);
  assert.equal((await request('/inventory/1', 'PATCH', {}, admin)).status, 404);
  assert.equal((await request('/inventory/1/movements', 'POST', {}, admin)).status, 404);
});

test('delivery usa endereços cadastrados e preserva dados dos pedidos após alterações', async (t) => {
  const { request, json, setup, signIn } = await httpFixture(t), admin = await setup();
  await json('/products', 'POST', { name: 'Suco', category: 'Bebidas', price: 1000 }, admin);
  await json('/staff', 'POST', { name: 'Maria', login: 'maria', email: 'maria@example.com', password: temporary }, admin);
  const staff = await signIn('maria');
  assert.equal((await request('/delivery-neighborhoods', 'POST', { name: 'Centro' }, staff)).status, 403);
  const area = await json('/delivery-neighborhoods', 'POST', { name: 'Centro' }, admin);
  const street = await json('/delivery-streets', 'POST', { neighborhood_id: area.id, name: 'Rua A' }, admin);
  assert.equal((await json('/delivery-locations', 'GET', undefined, staff)).streets[0].name, 'Rua A');
  const data = { customer: 'Ana', order_type: 'delivery', delivery_payment_method: 'Pix', delivery_phone: '82999999999',
    neighborhood_id: area.id, street_id: street.id, delivery_number: '10', delivery_complement: 'Casa',
    items: [{ product: 1, price: 1000, qty: 1 }] };
  assert.equal((await request('/orders', 'POST', { ...data, delivery_number: '' }, staff)).status, 400);
  assert.equal((await request('/orders', 'POST', { ...data, street_id: 999 }, staff)).status, 400);
  assert.equal((await request('/orders', 'POST', { ...data, delivery_address: '  ' }, staff)).status, 400);
  const typed = await json('/orders', 'POST', { ...data, delivery_address: 'Rua digitada', street_id: undefined }, staff);
  assert.equal((await json('/orders/' + typed.id, 'GET', undefined, staff)).delivery_address, 'Rua digitada');
  const created = await json('/orders', 'POST', data, staff);
  await json('/delivery-neighborhoods/' + area.id, 'PATCH', { name: 'Centro novo' }, admin);
  await json('/delivery-streets/' + street.id, 'PATCH', { neighborhood_id: area.id, name: 'Rua B' }, admin);
  await json('/delivery-neighborhoods/' + area.id, 'DELETE', {}, admin);
  const order = await json('/orders/' + created.id, 'GET', undefined, staff);
  assert.equal(order.delivery_phone, data.delivery_phone);
  assert.equal(order.delivery_address, 'Rua A');
  assert.equal(order.delivery_neighborhood, 'Centro');
  assert.equal(order.delivery_number, '10');
  assert.equal(order.delivery_complement, 'Casa');
  assert.equal(order.balance, 0);
  assert.equal((await json('/delivery-locations', 'GET', undefined, staff)).streets.length, 0);
  const local = await json('/orders', 'POST', { customer: 'João', items: data.items }, staff);
  assert.equal((await json('/orders/' + local.id, 'GET', undefined, staff)).order_type, 'local');
});

test('taxa por bairro integra o total do delivery e fica fixada até o despacho', async (t) => {
  const { request, json, setup } = await httpFixture(t), admin = await setup();
  await json('/products', 'POST', { name: 'Suco', category: 'Bebidas', price: 1000 }, admin);
  const area = await json('/delivery-neighborhoods', 'POST', { name: 'Centro', delivery_fee: 500 }, admin);
  assert.equal((await json('/delivery-locations', 'GET', undefined, admin)).neighborhoods[0].delivery_fee, 500);
  for (const value of [-1, 0.5, '10', 100000000])
    assert.equal((await request('/delivery-neighborhoods/' + area.id, 'PATCH', { name: 'Centro', delivery_fee: value }, admin)).status, 400);
  const delivery = { customer: 'Ana', order_type: 'delivery', delivery_payment_method: 'Pix', delivery_phone: '82999999999',
    neighborhood_id: area.id, delivery_address: 'Rua A', delivery_number: '10', delivery_fee: 500,
    items: [{ product: 1, price: 1000, qty: 1 }] };
  const created = await json('/orders', 'POST', delivery, admin);
  let order = await json('/orders/' + created.id, 'GET', undefined, admin);
  assert.equal(order.delivery_fee, 500);
  assert.equal(order.total, 1500);
  assert.equal(order.balance, 0);
  await json('/delivery-neighborhoods/' + area.id, 'PATCH', { name: 'Centro', delivery_fee: 800 }, admin);
  assert.equal((await request('/orders', 'POST', delivery, admin)).status, 409);
  assert.equal((await json('/orders/' + created.id, 'GET', undefined, admin)).total, 1500);
  const second = await json('/orders', 'POST', { ...delivery, delivery_fee: 800 }, admin);
  assert.equal((await json('/orders/' + second.id, 'GET', undefined, admin)).total, 1800);
  assert.equal((await request('/orders/' + created.id + '/payments', 'POST',
    { method: 'Pix', amount: 1200, balance: 0 }, admin)).status, 400);
  const dispatched = await json('/orders/' + created.id + '/dispatch', 'POST',
    { version: order.version }, admin);
  assert.equal(dispatched.status, 'closed');
  order = await json('/orders/' + created.id, 'GET', undefined, admin);
  assert.equal(order.status, 'closed');
  assert.ok(order.dispatched_at);
  assert.equal(order.payments.length, 0);
  assert.equal(order.balance, 0);
  const day = (await json('/state', 'GET', undefined, admin)).day;
  const report = await json('/reports?period=' + day, 'GET', undefined, admin);
  assert.equal(report.days[0].total, 0);
  assert.equal(report.orders.find((item) => item.id === created.id).total, 1500);
  const other = await json('/orders/' + second.id, 'GET', undefined, admin);
  await json('/orders/' + second.id + '/items/' + other.lines[0].id, 'DELETE', { version: other.version, qty: 1 }, admin);
  const cancelled = await json('/orders/' + second.id, 'GET', undefined, admin);
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.total, 0);
  const local = await json('/orders', 'POST', { customer: 'Local', items: delivery.items }, admin);
  assert.equal((await json('/orders/' + local.id, 'GET', undefined, admin)).total, 1000);
});

test('delivery identifica cadastro pelo telefone e recupera último endereço sem confundir nomes', async (t) => {
  const { json, request, setup } = await httpFixture(t), admin = await setup();
  await json('/products', 'POST', { name: 'Suco', category: 'Bebidas', price: 1000 }, admin);
  const area = await json('/delivery-neighborhoods', 'POST', { name: 'Centro', delivery_fee: 500 }, admin);
  const items = [{ product: 1, price: 1000, qty: 1 }];
  const delivery = { order_type: 'delivery', delivery_payment_method: 'Pix', neighborhood_id: area.id, delivery_address: 'Rua A',
    delivery_number: '10', delivery_complement: 'Casa azul', items };
  await json('/orders', 'POST', { ...delivery, customer: 'Ana', delivery_phone: '(82) 99999-9999' }, admin);
  await json('/orders', 'POST', { ...delivery, customer: 'Ana', delivery_phone: '82988888888',
    delivery_address: 'Rua B', delivery_number: '20' }, admin);
  assert.equal((await json('/delivery-customer?phone=82999999999', 'GET', undefined, admin)).customer.address, 'Rua A');
  assert.equal((await json('/delivery-customer?phone=82988888888', 'GET', undefined, admin)).customer.address, 'Rua B');
  assert.equal((await json('/delivery-customer?phone=82977777777', 'GET', undefined, admin)).customer, null);
  assert.equal((await request('/delivery-customer?phone=123', 'GET', undefined, admin)).status, 400);
  await json('/orders', 'POST', { ...delivery, customer: 'Ana', delivery_phone: '82999999999',
    delivery_address: 'Rua C', delivery_number: '30' }, admin);
  assert.equal((await json('/delivery-customer?phone=(82)99999-9999', 'GET', undefined, admin)).customer.address, 'Rua C');
});
