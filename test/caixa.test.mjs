import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../store.mjs';

function fixture(t, time = '2026-03-31T22:00:00-03:00') {
  let now = Date.parse(time);
  const dir = mkdtempSync(path.join(tmpdir(), 'comanda-test-'));
  const file = path.join(dir, 'db.sqlite');
  const s = openStore(file, () => now);
  t.after(() => {
    s.db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const admin = s.setup({ name: 'Gerência', login: 'admin', password: 'senha-apenas-de-teste' });
  const act = (u, name, data, key = randomUUID()) => s.mutate(u, key, name, data);
  const employee = act(admin, 'staff', {
    name: 'Maria',
    login: 'maria',
    password: 'senha-apenas-de-teste',
  });
  act(admin, 'product', { name: 'Suco', category: 'Bebidas', price: 1000 });
  const items = [{ product: 1, price: 1000, qty: 3 }];
  const open = () => act(employee, 'open', { customer: 'Ana', items }).id;
  const pay = (u, id, amount, balance, method = 'Pix', key) =>
    act(u, 'pay', { id, amount, balance, method }, key);
  return {
    s,
    admin,
    employee,
    act,
    items,
    open,
    pay,
    file,
    set: (t) => {
      now = Date.parse(t);
    },
    now: () => now,
  };
}
test('permissões, autoria e preservação de itens ao editar e remover o cardápio', (t) => {
  const f = fixture(t),
    id = f.open();
  assert.equal(f.s.detail(id, f.employee).creator, f.employee.id);
  assert.equal(f.s.state(f.employee).staff.length, 0);
  assert.throws(() => f.s.setup({}), /já existe/);
  for (const name of ['staff', 'product', 'removeProduct', 'closeDay'])
    assert.throws(() => f.act(f.employee, name, {}), /exclusivo/);
  assert.throws(() => f.s.report(f.employee, '2026-03'), /exclusivo/);
  f.act(f.admin, 'product', { id: 1, name: 'Suco novo', category: 'Bebidas', price: 1500 });
  assert.throws(() => f.act(f.employee, 'add', { id, items: f.items }), /cardápio mudou/);
  f.act(f.employee, 'add', { id, items: [{ product: 1, price: 1500, qty: 1 }] });
  f.act(f.admin, 'removeProduct', { id: 1 });
  const o = f.s.detail(id, f.employee);
  assert.deepEqual(
    o.lines.map((l) => [l.name, l.price]),
    [
      ['Suco', 1000],
      ['Suco novo', 1500],
    ],
  );
  assert.equal(o.total, 4500);
  assert.deepEqual(f.s.state(f.admin).products, []);
});
test('repetição de requisição e pagamentos simultâneos com saldo desatualizado', (t) => {
  const f = fixture(t),
    key = randomUUID(),
    id = f.open();
  f.pay(f.employee, id, 1200, 3000, 'Pix', key);
  f.pay(f.employee, id, 1200, 3000, 'Pix', key);
  assert.throws(() => f.pay(f.admin, id, 1200, 3000, 'Dinheiro'), /saldo mudou/);
  f.pay(f.admin, id, 1800, 1800, 'Dinheiro');
  const r = f.s.report(f.admin, '2026-03-31');
  assert.equal(r.payments.length, 2);
  assert.deepEqual([r.days[0].cash, r.days[0].pix, r.days[0].total], [1800, 1200, 3000]);
  assert.equal(r.orders.length, 1);
  assert.deepEqual(new Set(r.payments.map((p) => p.user_id)), new Set([f.employee.id, f.admin.id]));
});
test('correções, estorno parcial com motivo e proteção do valor pago', (t) => {
  const f = fixture(t),
    id = f.open(),
    line = f.s.detail(id, f.admin).lines[0].id;
  f.pay(f.employee, id, 2000, 3000, 'Cartão');
  const reduce = { id, version: 1, line, qty: 2, reason: 'Item devolvido' };
  assert.throws(() => f.act(f.employee, 'reduce', reduce), /exclusivo/);
  assert.throws(() => f.act(f.admin, 'reduce', reduce), /Estorne primeiro/);
  assert.throws(() => f.act(f.admin, 'refund', { id, payment: 1, amount: 1000, reason: '' }), /motivo/);
  f.act(f.admin, 'refund', { id, payment: 1, amount: 1000, reason: 'Devolução' });
  f.act(f.admin, 'reduce', { ...reduce, version: 2 });
  const o = f.s.detail(id, f.admin);
  assert.equal(o.status, 'closed');
  assert.equal(o.paid, 1000);
  assert.equal(o.changes[0].reason, 'Item devolvido');
  assert.equal(f.s.report(f.admin, '2026-03-31').days[0].card, 1000);
});
test('fechamento à 1h entre meses, pagamento parcial e retomada após desligamento', (t) => {
  const f = fixture(t, '2026-04-01T00:50:00-03:00'),
    id = f.open();
  f.pay(f.employee, id, 1000, 3000);
  f.set('2026-04-01T08:13:00-03:00');
  const restarted = openStore(f.file, f.now);
  try {
    assert.equal(restarted.state(f.employee).orders[0].balance, 2000);
    const old = restarted.report(f.admin, '2026-03').days[0];
    assert.equal(old.day, '2026-03-31');
    assert.equal(old.closed, Date.parse('2026-04-01T01:00:00-03:00'));
    assert.equal(old.mode, 'automatic');
  } finally {
    restarted.db.close();
  }
  f.pay(f.admin, id, 2000, 2000, 'Cartão');
  assert.equal(f.s.report(f.admin, '2026-03').orders.length, 0);
  const april = f.s.report(f.admin, '2026-04');
  assert.equal(april.days[0].total, 2000);
  assert.equal(april.orders[0].id, id);
});
test('fechamento manual exige valores atuais e não fecha novamente à 1h', (t) => {
  const f = fixture(t, '2026-04-01T00:31:00-03:00'),
    id = f.open();
  f.pay(f.employee, id, 1000, 3000);
  assert.throws(() => f.act(f.admin, 'closeDay', { day: '2026-03-31', last: 0 }), /outro lançamento/);
  f.act(f.admin, 'closeDay', { day: '2026-03-31', last: 1 });
  f.pay(f.employee, id, 2000, 2000, 'Dinheiro');
  assert.throws(() => f.act(f.admin, 'closeDay', { day: '2026-04-01', last: 2 }), /já foi encerrado/);
  f.set('2026-04-01T01:00:00-03:00');
  assert.equal(f.s.tick(), '2026-04-01');
  assert.equal(f.s.report(f.admin, '2026-03').days[0].mode, 'manual');
  assert.equal(f.s.report(f.admin, '2026-04').days[0].closed, null);
});
