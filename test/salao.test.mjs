import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { test } from 'node:test';
import { openDatabase } from '../backend/infrastructure/database.mjs';
import { createPrintJobs } from '../backend/infrastructure/print-jobs.mjs';
import { receiptRows } from '../backend/infrastructure/windows-printing.mjs';
import { httpFixture, temporary } from './http-fixture.mjs';
import { openStore } from '../store.mjs';

test('Salão confirma, imprime uma vez por operação e preserva pagamentos após acréscimos', async (t) => {
  const fixture = await httpFixture(t, { COMANDA_THERMAL_PRINTER: '' });
  const admin = await fixture.setup();
  await fixture.json('/staff', 'POST', {
    name: 'Atendente', login: 'staff', password: temporary, email: 'staff@example.com',
  }, admin);
  const staff = await fixture.signIn('staff');
  await fixture.json('/products', 'POST', { name: 'Pão', category: 'Lanches', price: 1200 }, admin);
  const [product] = await fixture.json('/products', 'GET', undefined, admin);
  const item = { product: product.id, price: 1200, qty: 1, notes: 'Sem pimentão' };
  const payload = { customer: '  João  ', order_type: 'salao', items: [{ ...item, qty: 3 }] };
  const key = { 'Idempotency-Key': randomUUID() };
  assert.equal((await fixture.request('/orders', 'POST', { ...payload, customer: '  ' }, staff)).status, 400);
  assert.equal((await fixture.request('/orders', 'POST', { ...payload, items: [] }, staff)).status, 400);
  const [initial, replay] = await Promise.all([
    fixture.json('/orders', 'POST', payload, staff, key),
    fixture.json('/orders', 'POST', payload, staff, key),
  ]);
  assert.deepEqual(replay, initial);

  const route = '/orders/' + initial.id;
  const order = await fixture.json(route, 'GET', undefined, staff);
  assert.equal(order.customer, 'João');
  assert.equal(order.paid, 0);
  assert.equal(order.delivery_phone, '');
  assert.equal(order.balance, 3600);
  assert.equal((await fixture.json('/orders/board', 'GET', undefined, staff)).orders[0].order_type, 'salao');
  const paid = await fixture.json(route + '/payments', 'POST', { balance: 3600, amount: 3600, method: 'Pix' }, staff);
  assert.equal(paid.status, 'closed');
  assert.equal((await fixture.json('/orders/history', 'GET', undefined, staff)).items[0].order_type, 'salao');
  const additions = { opened: order.opened, items: [item] };
  const addKey = { 'Idempotency-Key': randomUUID() };
  const addition = await fixture.json(route + '/items', 'POST', additions, staff, addKey);
  assert.deepEqual(await fixture.json(route + '/items', 'POST', additions, staff, addKey), addition);
  assert.equal(addition.status, 'open');
  assert.equal((await fixture.request(route + '/payments', 'POST', { balance: 3600, amount: 3600, method: 'Pix' }, staff)).status, 409);
  const updated = await fixture.json(route, 'GET', undefined, staff);
  assert.equal(updated.order_number, order.order_number);
  assert.equal(updated.total, 4800);
  assert.equal(updated.paid, 3600);
  assert.equal(updated.balance, 1200);

  const db = openDatabase(path.join(fixture.data, 'comanda.sqlite'));
  fixture.trackDb(db.db);
  const queue = createPrintJobs(db);
  let now = Date.now();
  const first = queue.claim(now, 'Térmica de teste');
  assert.equal(first.id, initial.print_job);
  assert.equal(queue.claim(now, 'Térmica de teste'), null);
  queue.finish(first, { status: 'retry', error: 'Sem papel' }, now);
  assert.equal(queue.claim(now, 'Térmica de teste'), null);
  now += 5000;
  const recovered = createPrintJobs(db).claim(now, 'Térmica de teste');
  assert.equal(recovered.id, initial.print_job);
  assert.equal(JSON.parse(recovered.payload).total, 3600);
  queue.finish(recovered, { status: 'sent' }, now);
  const second = queue.claim(now, 'Térmica de teste');
  assert.equal(second.id, addition.print_job);
  const receipt = receiptRows(second).join('\n');
  assert.match(receipt, /ACRÉSCIMOS DESTA COMANDA\n1× Pão/);
  assert.match(receipt, /PEDIDO COMPLETO\n4× Pão/);
  // Um envio interrompido aguarda conferência, em vez de duplicar papel.
  assert.equal(queue.claim(now + 120001, 'Térmica de teste'), null);
  const pending = await fixture.json('/orders/print-pending', 'GET', undefined, staff);
  assert.equal(pending.orders[0].pending, 1);
  const copy = await fixture.json(route + '/print-jobs/' + second.id + '/reprint', 'POST', {}, staff);
  assert.equal(queue.claim(now + 120001, 'Térmica de teste').id, copy.print_job);
  assert.equal((await fixture.json(route, 'GET', undefined, staff)).lines[0].qty, 4);

  db.db.exec("CREATE TRIGGER reject_print_job BEFORE INSERT ON print_jobs BEGIN SELECT RAISE(ABORT, 'falha simulada na fila'); END;");
  const store = openStore(path.join(fixture.data, 'comanda.sqlite'));
  fixture.trackDb(store.db);
  assert.throws(() => store.mutate({ id: 2, role: 'staff' }, randomUUID(), 'open',
    { ...payload, customer: 'Falha na transação' }), /falha simulada na fila/);
  assert.equal(db.get("SELECT id FROM orders WHERE customer='Falha na transação'"), undefined);
});
