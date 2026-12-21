import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { httpFixture, password, temporary } from './http-fixture.mjs';

async function connect(t, f, actor) {
  const controller = new AbortController();
  t.after(() => controller.abort());
  const response = await fetch(f.url + '/orders/events', {
    headers: { Cookie: actor.cookie, Accept: 'text/event-stream' },
    signal: controller.signal,
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/event-stream/);
  assert.match(response.headers.get('cache-control'), /no-store/);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  async function next() {
    while (!buffer.includes('\n\n')) {
      const { done, value } = await reader.read();
      if (done) return null;
      buffer += value;
    }
    const end = buffer.indexOf('\n\n');
    const frame = buffer.slice(0, end);
    buffer = buffer.slice(end + 2);
    return frame;
  }
  return { next, close: () => controller.abort() };
}

async function setup(t) {
  const f = await httpFixture(t), admin = await f.setup();
  await f.json('/products', 'POST', { name: 'Suco', category: 'Bebidas', price: 500 }, admin);
  await f.json('/staff', 'POST', { name: 'Atendente', login: 'staff', password: temporary, email: 'staff@example.com' }, admin);
  return { ...f, admin, staff: await f.signIn('staff') };
}
const order = { customer: 'Pedido local', items: [{ product: 1, price: 500, qty: 1 }] };

test('SSE sincroniza revisões após commit, ignora falhas e repetições e recupera mudanças na reconexão',
  { timeout: 20000 }, async (t) => {
    const f = await setup(t);
    const first = await connect(t, f, f.admin), second = await connect(t, f, f.staff);
    const initial = await first.next();
    assert.match(initial, /^data: [0-9a-f-]{36}$/);
    assert.equal(await second.next(), initial);
    const headers = { 'Idempotency-Key': 'pedido-unico-teste-001' };
    const created = await f.json('/orders', 'POST', order, f.staff, headers);
    const opened = await first.next();
    assert.notEqual(opened, initial);
    assert.equal(await second.next(), opened);
    const board = await f.json('/orders/board', 'GET', undefined, f.admin);
    assert.equal(opened, 'data: ' + board.revision);
    assert.equal(board.orders[0].id, created.id);
    second.close();
    await f.json('/orders', 'POST', order, f.staff, headers);
    const payments = '/orders/' + created.id + '/payments';
    assert.equal((await f.request(payments, 'POST', { method: 'Pix', balance: 400, amount: 400 }, f.staff)).status, 409);
    await f.json(payments, 'POST', { method: 'Pix', balance: 500, amount: 500 }, f.staff);
    const paid = await first.next();
    assert.notEqual(paid, opened);
    const resumed = await connect(t, f, f.staff);
    assert.equal(await resumed.next(), paid);
    const latest = await f.json('/orders/board?since=' + board.revision, 'GET', undefined, f.staff);
    assert.equal('data: ' + latest.revision, paid);
    assert.deepEqual(latest.orders, []);
  });

test('SSE exige autenticação e encerra fluxos revogados ou expirados sem renovar a atividade',
  { timeout: 20000 }, async (t) => {
    const f = await setup(t);
    assert.equal((await f.request('/orders/events')).status, 401);
    const removed = await connect(t, f, f.admin), expired = await connect(t, f, f.staff);
    await removed.next();
    await expired.next();
    const db = f.trackDb(new DatabaseSync(path.join(f.data, 'comanda.sqlite')));
    db.prepare('UPDATE sessions SET expires=0 WHERE user_id<>1').run();
    const staff = await f.signIn('staff', password);
    await f.json('/logout', 'POST', {}, f.admin);
    await f.json('/orders', 'POST', order, staff);
    for (const stream of [removed, expired]) {
      assert.equal(await stream.next(), 'event: restricted\ndata: reload');
      assert.equal(await stream.next(), null);
    }
  });
