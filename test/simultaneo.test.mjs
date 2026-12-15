import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

test(
  'dois atendentes lançam itens simultaneamente e recebem o saldo uma única vez',
  { timeout: 15000 },
  async (t) => {
    const data = await mkdtemp(path.join(tmpdir(), 'comanda-http-'));
    const child = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], {
      env: {
        ...process.env,
        COMANDA_HOST: '127.0.0.1',
        COMANDA_DATA: data,
        COMANDA_BACKUP_DIR: '',
        PORT: '0',
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null) {
        const exit = once(child, 'exit');
        child.kill();
        await exit;
      }
      await rm(data, { recursive: true, force: true });
    });
    const [ready] = await once(child.stdout, 'data');
    const url = 'http://127.0.0.1:' + String(ready).match(/porta (\d+)/)[1] + '/api/';
    const post = (route, body, cookie = '') =>
      fetch(url + route, {
        method: 'POST',
        headers: { cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    const adminRes = await post('setup', {
      name: 'Admin',
      login: 'gerencia',
      password: 'senha-de-teste',
    });
    assert.equal(adminRes.status, 200);
    const admin = adminRes.headers.get('set-cookie').split(';')[0];
    const act = (cookie, action, data, key = randomUUID()) =>
      post('action', { action, data, key }, cookie);
    assert.equal(
      (await act(admin, 'staff', { name: 'Atendente', login: 'staff', password: 'senha-de-teste' }))
        .status,
      200,
    );
    const staffRes = await post('login', { login: 'staff', password: 'senha-de-teste' });
    const staff = staffRes.headers.get('set-cookie').split(';')[0];
    assert.equal(
      (await act(admin, 'product', { name: 'Café', category: 'Bebidas', price: 500 })).status,
      200,
    );
    const items = [{ product: 1, price: 500, qty: 1 }];
    const { id } = await (await act(staff, 'open', { customer: 'Ana', items })).json();
    const additions = await Promise.all([
      act(staff, 'add', { id, items }),
      act(admin, 'add', { id, items }),
    ]);
    assert.deepEqual(
      additions.map((r) => r.status),
      [200, 200],
    );
    const order = await (await fetch(url + 'order?id=' + id, { headers: { cookie: admin } })).json();
    assert.equal(order.lines[0].qty, 3);
    assert.equal(order.balance, 1500);
    const receipts = await Promise.all([
      act(staff, 'pay', { id, method: 'Pix', balance: 1500, amount: 1500 }),
      act(admin, 'pay', { id, method: 'Dinheiro', balance: 1500, amount: 1500 }),
    ]);
    assert.deepEqual(receipts.map((r) => r.status).sort(), [200, 409]);
    const end = await (await fetch(url + 'order?id=' + id, { headers: { cookie: admin } })).json();
    assert.equal(end.balance, 0);
    assert.equal(end.payments.length, 1);
    assert.equal(end.status, 'closed');
    assert.equal((await fetch(url + 'orders?status=closed')).status, 401);
    const completed = await (await fetch(url + 'orders?status=closed', { headers: { cookie: staff } })).json();
    assert.deepEqual(completed.map((order) => order.id), [id]);
    assert.equal((await fetch(url + 'orders/' + id, { headers: { cookie: staff } })).status, 200);
    assert.equal((await fetch(url + 'orders?status=deleted', { headers: { cookie: staff } })).status, 400);
    assert.equal((await fetch(url + 'reports?period=2026-03', { headers: { cookie: staff } })).status, 403);
    const movement = await (await fetch(url + 'state', { headers: { cookie: admin } })).json();
    const daily = await (await fetch(url + 'reports?period=' + movement.day, { headers: { cookie: admin } })).json();
    const sameDay = await (await fetch(url + `reports?from=${movement.day}&to=${movement.day}`, { headers: { cookie: admin } })).json();
    assert.deepEqual(sameDay, daily);
    const range = await (await fetch(url + 'reports?from=2000-01-01&to=' + movement.today, { headers: { cookie: admin } })).json();
    assert.equal(range.orders[0].id, id);
    assert.equal(range.payments.length, 1);
    assert.equal((await fetch(url + 'reports?period=2099-12-31', { headers: { cookie: admin } })).status, 400);
    assert.equal((await fetch(url + 'reports?period=2099-12', { headers: { cookie: admin } })).status, 400);
    assert.equal((await fetch(url + 'reports?from=2000-01-01&to=2099-12-31', { headers: { cookie: admin } })).status, 400);
    assert.equal((await fetch(url + 'reports?from=2026-03-31', { headers: { cookie: admin } })).status, 400);
    assert.equal((await fetch(url + 'reports?from=2026-03-31&to=2026-03-30', { headers: { cookie: admin } })).status, 400);
    assert.equal((await fetch(url + 'reports?period=2026-03&from=2026-03-01&to=2026-03-31', { headers: { cookie: admin } })).status, 400);
    const removeStaff = (id, cookie, key = randomUUID(), body = {}) =>
      fetch(url + 'staff/' + id, {
        method: 'DELETE',
        headers: { cookie, 'Content-Type': 'application/json', 'Idempotency-Key': key },
        body: JSON.stringify(body),
      });
    assert.equal((await removeStaff(2, staff)).status, 403);
    assert.equal((await removeStaff(1, admin)).status, 403);
    assert.equal((await removeStaff('invalido', admin, randomUUID(), { id: 2 })).status, 400);
    const deletionKey = randomUUID();
    assert.equal((await removeStaff(2, admin, deletionKey)).status, 200);
    assert.equal((await removeStaff(2, admin, deletionKey)).status, 200);
    assert.equal((await removeStaff(2, admin)).status, 409);
    assert.equal((await fetch(url + 'orders', { headers: { cookie: staff } })).status, 401);
    const session = await (await fetch(url + 'session', { headers: { cookie: staff } })).json();
    assert.equal(session.user, null);
    assert.equal((await post('login', { login: 'staff', password: 'senha-de-teste' })).status, 401);
    const members = await (await fetch(url + 'staff', { headers: { cookie: admin } })).json();
    assert.equal(members.length, 1);
    assert.equal(members[0].role, 'admin');
    const preserved = await (await fetch(url + 'orders/' + id, { headers: { cookie: admin } })).json();
    assert.equal(preserved.creator_name, 'Atendente');
    assert.deepEqual(preserved.payments, end.payments);
  },
);

test(
  'API de pedidos aceita vendas simultâneas e não disponibiliza recursos de estoque',
  { timeout: 15000 },
  async (t) => {
    const data = await mkdtemp(path.join(tmpdir(), 'comanda-rest-http-'));
    const child = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], {
      env: {
        ...process.env,
        COMANDA_HOST: '127.0.0.1',
        COMANDA_DATA: data,
        COMANDA_BACKUP_DIR: '',
        PORT: '0',
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null) {
        const ended = once(child, 'exit');
        child.kill();
        await ended;
      }
      await rm(data, { recursive: true, force: true });
    });
    const [ready] = await once(child.stdout, 'data'),
      url = 'http://127.0.0.1:' + String(ready).match(/porta (\d+)/)[1] + '/api';
    const setup = await fetch(url + '/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Admin', login: 'admin', password: 'senha-apenas-de-teste' }),
    });
    const cookie = setup.headers.get('set-cookie').split(';')[0];
    const send = (path, method, payload, key = randomUUID()) =>
      fetch(url + path, {
        method,
        headers: { cookie, 'Content-Type': 'application/json', 'Idempotency-Key': key },
        body: JSON.stringify(payload),
      });
    await send('/products', 'POST', { name: 'Suco', category: 'Bebidas', price: 1000 });
    const body = { customer: 'Ana', items: [{ product: 1, price: 1000, qty: 1, notes: 'Sem gelo' }] };
    const results = await Promise.all([
      send('/orders', 'POST', body),
      send('/orders', 'POST', { ...body, customer: 'João' }),
    ]);
    assert.deepEqual(results.map((r) => r.status), [200, 200]);
    const state = await (await fetch(url + '/state', { headers: { cookie } })).json();
    assert.deepEqual(state.products, [{ id: 1, name: 'Suco', category: 'Bebidas', price: 1000 }]);
    assert.equal(state.orders.length, 2);
    const order = state.orders[0];
    const key = randomUUID(),
      remove = { version: order.version, reason: 'Cliente desistiu' };
    await send('/orders/' + order.id, 'DELETE', remove, key);
    await send('/orders/' + order.id, 'DELETE', remove, key);
    const remaining = await (await fetch(url + '/orders', { headers: { cookie } })).json();
    assert.equal(remaining.length, 1);
    const detail = await (await fetch(url + '/orders/' + order.id, { headers: { cookie } })).json();
    assert.equal(detail.status, 'deleted');
    assert.equal((await fetch(url + '/inventory', { headers: { cookie } })).status, 404);
    assert.equal((await send('/inventory/1', 'PATCH', {})).status, 404);
    assert.equal((await send('/inventory/1/movements', 'POST', {})).status, 404);
  },
);
