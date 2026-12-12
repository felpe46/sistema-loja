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
  assert.throws(() => f.act(f.employee, 'reduce', reduce), /Estorne primeiro/);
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

test('observações distintas separam itens e funcionário edita quantidade e observação', (t) => {
  const f = fixture(t);
  const id = f.act(f.employee, 'open', {
    customer: 'Ana',
    items: [
      { product: 1, price: 1000, qty: 1, notes: 'Sem açúcar' },
      { product: 1, price: 1000, qty: 2, notes: 'Com gelo' },
    ],
  }).id;
  let o = f.s.detail(id, f.employee);
  assert.deepEqual(
    o.lines.map((l) => [l.qty, l.notes]),
    [
      [1, 'Sem açúcar'],
      [2, 'Com gelo'],
    ],
  );
  assert.throws(
    () =>
      f.act(f.employee, 'editLine', {
        id,
        version: 0,
        line: o.lines[0].id,
        qty: 1,
        notes: 'x'.repeat(501),
      }),
    /500/,
  );
  f.act(f.employee, 'editLine', { id, version: 0, line: o.lines[0].id, qty: 2, notes: 'Com gelo' });
  o = f.s.detail(id, f.employee);
  assert.equal(o.lines.length, 1);
  assert.deepEqual([o.total, o.lines[0].qty, o.lines[0].notes], [4000, 4, 'Com gelo']);
  assert.equal(o.changes[0].user_id, f.employee.id);
  assert.throws(
    () => f.act(f.employee, 'editLine', { id, version: 0, line: o.lines[0].id, qty: 1, notes: '' }),
    /pedido mudou/,
  );
  f.pay(f.employee, id, 1000, 4000);
  o = f.s.detail(id, f.employee);
  f.act(f.employee, 'editLine', {
    id,
    version: o.version,
    line: o.lines[0].id,
    qty: 2,
    notes: 'Pouco gelo',
    reason: 'Cliente corrigiu',
  });
  o = f.s.detail(id, f.employee);
  assert.deepEqual([o.total, o.paid, o.balance], [2000, 1000, 1000]);
  assert.throws(
    () =>
      f.act(f.employee, 'reduce', {
        id,
        version: o.version,
        line: o.lines[0].id,
        qty: 2,
        reason: 'Cancelado',
      }),
    /Estorne primeiro/,
  );
  f.act(f.employee, 'reduce', {
    id,
    version: o.version,
    line: o.lines[0].id,
    qty: 1,
    reason: 'Item devolvido',
  });
  assert.equal(f.s.detail(id, f.employee).status, 'closed');
});

test('exclusão administrativa estorna apenas o restante e preserva fechamento anterior', (t) => {
  const f = fixture(t),
    id = f.open();
  f.pay(f.employee, id, 1000, 3000, 'Pix');
  f.pay(f.employee, id, 2000, 2000, 'Cartão');
  f.act(f.admin, 'refund', { id, payment: 1, amount: 500, reason: 'Devolução parcial' });
  const o = f.s.detail(id, f.admin);
  assert.throws(
    () => f.act(f.employee, 'deleteOrder', { id, version: o.version, reason: 'Erro' }),
    /exclusivo/,
  );
  assert.throws(
    () => f.act(f.employee, 'editOrder', { id, version: o.version, customer: 'Outra pessoa' }),
    /exclusivo/,
  );
  f.set('2026-04-01T10:00:00-03:00');
  const key = randomUUID();
  f.act(
    f.admin,
    'deleteOrder',
    { id, version: o.version, reason: 'Pedido lançado incorretamente' },
    key,
  );
  f.act(
    f.admin,
    'deleteOrder',
    { id, version: o.version, reason: 'Pedido lançado incorretamente' },
    key,
  );
  const deleted = f.s.detail(id, f.admin);
  assert.equal(deleted.status, 'deleted');
  assert.equal(deleted.paid, 0);
  assert.deepEqual(
    deleted.payments.filter((p) => p.at === f.now()).map((p) => [p.method, p.amount]),
    [
      ['Pix', -500],
      ['Cartão', -2000],
    ],
  );
  assert.equal(deleted.changes[0].reason, 'Pedido lançado incorretamente');
  assert.equal(f.s.state(f.employee).orders.length, 0);
  assert.equal(f.s.report(f.admin, '2026-03-31').days[0].total, 2500);
  assert.equal(f.s.report(f.admin, '2026-04-01').days[0].total, -2500);
  assert.throws(
    () => f.act(f.admin, 'editOrder', { id, version: deleted.version, customer: 'Ana' }),
    /encerrado/,
  );
});

test('edição administrativa de pedido quitado mantém data e reabre saldo quando necessário', (t) => {
  const f = fixture(t),
    id = f.open();
  f.pay(f.employee, id, 3000, 3000);
  f.set('2026-04-01T10:00:00-03:00');
  let o = f.s.detail(id, f.admin);
  f.act(f.admin, 'editOrder', { id, version: o.version, customer: 'Ana corrigida' });
  o = f.s.detail(id, f.admin);
  assert.equal(o.customer, 'Ana corrigida');
  assert.equal(o.finish_day, '2026-03-31');
  assert.throws(
    () =>
      f.act(f.employee, 'editLine', {
        id,
        version: o.version,
        line: o.lines[0].id,
        qty: 4,
        notes: 'Com gelo',
      }),
    /encerrado/,
  );
  f.act(f.admin, 'editLine', { id, version: o.version, line: o.lines[0].id, qty: 4, notes: 'Com gelo' });
  o = f.s.detail(id, f.admin);
  assert.equal(o.status, 'open');
  assert.equal(o.balance, 1000);
});

test('estoque integra inclusões, edições, retiradas e exclusão com repetição segura', (t) => {
  const f = fixture(t),
    key = randomUUID();
  const config = {
    id: 1,
    enabled: true,
    balance: 10,
    minimum: 3,
    version: 0,
    reason: 'Contagem inicial',
  };
  f.act(f.admin, 'stockConfig', config, key);
  f.act(f.admin, 'stockConfig', config, key);
  const id = f.open();
  assert.equal(f.s.stock(f.admin).products[0].stock, 7);
  f.act(f.employee, 'add', { id, items: [{ product: 1, price: 1000, qty: 2 }] });
  let o = f.s.detail(id, f.employee);
  f.act(f.employee, 'editLine', {
    id,
    version: o.version,
    line: o.lines[0].id,
    qty: 2,
    notes: 'Com gelo',
  });
  o = f.s.detail(id, f.employee);
  assert.equal(f.s.stock(f.admin).products[0].stock, 8);
  f.act(f.employee, 'reduce', { id, version: o.version, line: o.lines[0].id, qty: 1 });
  o = f.s.detail(id, f.admin);
  const deletion = randomUUID(),
    data = { id, version: o.version, reason: 'Cliente cancelou' };
  f.act(f.admin, 'deleteOrder', data, deletion);
  f.act(f.admin, 'deleteOrder', data, deletion);
  assert.equal(f.s.stock(f.admin).products[0].stock, 10);
  assert.throws(
    () => f.act(f.admin, 'stockMove', { id: 1, direction: 'out', qty: 11, reason: 'Perda' }),
    /Estoque insuficiente/,
  );
  assert.throws(
    () => f.act(f.employee, 'stockMove', { id: 1, direction: 'in', qty: 1, reason: 'Compra' }),
    /exclusivo/,
  );
  assert.throws(() => f.s.stock(f.employee), /exclusivo/);
});

test('falta de estoque reverte todo o pedido e seu histórico de movimentação', (t) => {
  const f = fixture(t);
  f.act(f.admin, 'stockConfig', {
    id: 1,
    enabled: true,
    balance: 2,
    minimum: 1,
    version: 0,
    reason: 'Contagem',
  });
  assert.throws(() => f.open(), /Estoque insuficiente/);
  assert.equal(f.s.state(f.admin).orders.length, 0);
  assert.equal(f.s.stock(f.admin).products[0].stock, 2);
  assert.equal(f.s.stock(f.admin).movements.length, 1);
});

test('pedidos anteriores ao controle não devolvem unidades nunca baixadas', (t) => {
  const f = fixture(t),
    id = f.open();
  f.act(f.admin, 'stockConfig', {
    id: 1,
    enabled: true,
    balance: 10,
    minimum: 2,
    version: 0,
    reason: 'Contagem',
  });
  let o = f.s.detail(id, f.employee);
  f.act(f.employee, 'reduce', { id, version: o.version, line: o.lines[0].id, qty: 1 });
  assert.equal(f.s.stock(f.admin).products[0].stock, 10);
  f.act(f.employee, 'add', { id, items: [{ product: 1, price: 1000, qty: 1 }] });
  assert.equal(f.s.stock(f.admin).products[0].stock, 9);
  o = f.s.detail(id, f.admin);
  f.act(f.admin, 'removeProduct', { id: 1 });
  f.act(f.admin, 'deleteOrder', { id, version: o.version, reason: 'Cancelamento' });
  assert.equal(f.s.db.prepare('SELECT stock FROM products WHERE id=1').get().stock, 10);
});
