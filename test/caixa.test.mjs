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
  for (const name of ['staff', 'removeStaff', 'product', 'removeProduct', 'closeDay'])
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

test('banco existente mantém vendas e ignora antigos saldos ao criar, editar e excluir pedidos', (t) => {
  const f = fixture(t),
    previousId = f.open();
  f.pay(f.employee, previousId, 1000, 3000);
  // Reproduz um banco da versão anterior, com controle ativo e saldo zerado.
  f.s.db.exec(`
    ALTER TABLE products ADD COLUMN stock_enabled INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE products ADD COLUMN stock INTEGER NOT NULL DEFAULT 0 CHECK(stock>=0);
    ALTER TABLE products ADD COLUMN stock_minimum INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE products ADD COLUMN stock_version INTEGER NOT NULL DEFAULT 0;
    CREATE TABLE stock_movements(id INTEGER PRIMARY KEY,product INTEGER NOT NULL,
      delta INTEGER NOT NULL,user_id INTEGER NOT NULL,at INTEGER NOT NULL,
      order_id INTEGER,reason TEXT NOT NULL);
  `);
  f.s.db.prepare('INSERT INTO stock_movements VALUES(1,1,-3,?,?,?,?)')
    .run(f.employee.id, f.now(), previousId, 'Inclusão no pedido');
  const restarted = openStore(f.file, f.now);
  try {
    const act = (user, action, data) => restarted.mutate(user, randomUUID(), action, data);
    assert.deepEqual(restarted.state(f.admin).products.map((product) => ({ ...product })), [
      { id: 1, name: 'Suco', category: 'Bebidas', price: 1000 },
    ]);
    assert.equal(restarted.detail(previousId, f.admin).paid, 1000);
    const { id } = act(f.employee, 'open', {
      customer: 'João',
      items: [{ product: 1, price: 1000, qty: 5, notes: 'Sem gelo' }],
    });
    act(f.employee, 'add', { id, items: [{ product: 1, price: 1000, qty: 1 }] });
    let order = restarted.detail(id, f.employee);
    act(f.employee, 'editLine', {
      id, version: order.version, line: order.lines[0].id, qty: 8, notes: 'Sem gelo',
    });
    order = restarted.detail(id, f.employee);
    act(f.employee, 'reduce', {
      id, version: order.version, line: order.lines[0].id, qty: 2,
    });
    assert.equal(restarted.detail(id, f.employee).total, 7000);
    const previous = restarted.detail(previousId, f.admin);
    act(f.admin, 'deleteOrder', {
      id: previousId, version: previous.version, reason: 'Lançamento incorreto',
    });
    assert.equal(restarted.detail(previousId, f.admin).paid, 0);
    assert.equal(restarted.detail(previousId, f.admin).status, 'deleted');
    assert.equal(restarted.db.prepare('SELECT stock FROM products WHERE id=1').get().stock, 0);
    assert.equal(restarted.db.prepare('SELECT count(*) AS count FROM stock_movements').get().count, 1);
  } finally {
    restarted.db.close();
  }
});

test('remoção de funcionário revoga sessões e mantém autoria, valores e conta administrativa', (t) => {
  const f = fixture(t),
    id = f.open();
  f.pay(f.employee, id, 3000, 3000);
  const token = f.s.issue(f.employee.id),
    anotherToken = f.s.issue(f.employee.id),
    adminToken = f.s.issue(f.admin.id);
  assert.equal(f.s.session(token).id, f.employee.id);
  assert.throws(
    () => f.act(f.admin, 'removeStaff', { id: f.admin.id }),
    (error) => error.status === 403,
  );
  assert.throws(
    () => f.act(f.admin, 'removeStaff', { id: 99999 }),
    (error) => error.status === 404,
  );
  const key = randomUUID();
  f.act(f.admin, 'removeStaff', { id: f.employee.id }, key);
  f.act(f.admin, 'removeStaff', { id: f.employee.id }, key);
  assert.equal(f.s.session(token), undefined);
  assert.equal(f.s.session(anotherToken), undefined);
  assert.equal(f.s.session(adminToken).id, f.admin.id);
  assert.throws(
    () => f.open(),
    (error) => error.status === 401,
  );
  assert.throws(
    () => f.s.login({ login: 'maria', password: 'senha-apenas-de-teste' }),
    (error) => error.status === 401,
  );
  assert.throws(
    () => f.act(f.admin, 'removeStaff', { id: f.employee.id }),
    (error) => error.status === 409,
  );
  assert.equal(f.s.state(f.admin).staff.length, 1);
  const order = f.s.detail(id, f.admin);
  assert.equal(order.creator_name, 'Maria');
  assert.equal(order.payments[0].operator, 'Maria');
  assert.equal(f.s.report(f.admin, '2026-03-31').days[0].total, 3000);
  const restarted = openStore(f.file, f.now);
  try {
    assert.equal(restarted.session(token), undefined);
    assert.equal(restarted.state(f.admin).staff.length, 1);
    assert.equal(restarted.detail(id, f.admin).creator, f.employee.id);
  } finally {
    restarted.db.close();
  }
});

test('migração de contas existentes mantém login e permite remover funcionário após atualização', (t) => {
  const f = fixture(t),
    id = f.open();
  const token = f.s.issue(f.employee.id);
  // Reproduz o formato anterior à remoção de funcionários.
  f.s.db.exec('ALTER TABLE users DROP COLUMN active');
  const restarted = openStore(f.file, f.now);
  try {
    assert.equal(restarted.login({ login: 'maria', password: 'senha-apenas-de-teste' }).id, f.employee.id);
    assert.equal(restarted.session(token).id, f.employee.id);
    restarted.mutate(f.admin, randomUUID(), 'removeStaff', { id: f.employee.id });
    assert.equal(restarted.session(token), undefined);
    assert.equal(restarted.detail(id, f.admin).creator_name, 'Maria');
  } finally {
    restarted.db.close();
  }
});

test('relatório por intervalo inclui extremos, parcelas e estornos pelo dia de movimento', (t) => {
  const f = fixture(t, '2026-03-30T22:00:00-03:00'),
    first = f.open();
  f.pay(f.employee, first, 1000, 3000);
  f.set('2026-03-31T22:00:00-03:00');
  f.pay(f.employee, first, 1000, 2000);
  f.set('2026-04-01T00:30:00-03:00');
  f.pay(f.employee, first, 1000, 1000);
  f.set('2026-04-01T02:30:00-03:00');
  const second = f.open();
  f.pay(f.employee, second, 3000, 3000);
  f.set('2026-04-02T10:00:00-03:00');
  const payment = f.s.detail(second, f.admin).payments[0].id;
  f.act(f.admin, 'refund', { id: second, payment, amount: 500, reason: 'Devolução parcial' });
  f.pay(f.employee, second, 500, 500);
  f.set('2026-04-03T10:00:00-03:00');
  const outside = f.open();
  f.pay(f.employee, outside, 3000, 3000);
  const range = f.s.report(f.admin, { from: '2026-03-31', to: '2026-04-02' });
  assert.deepEqual(range.days.map((day) => day.day), ['2026-04-02', '2026-04-01', '2026-03-31']);
  assert.equal(range.days.reduce((total, day) => total + day.total, 0), 5000);
  assert.equal(range.payments.length, 5);
  assert.equal(range.payments.filter((entry) => entry.amount < 0).length, 1);
  assert.equal(range.payments.every((entry) => entry.customer === 'Ana'), true);
  assert.deepEqual(range.orders.map((order) => order.id), [second, first]);
  assert.equal(range.period, '2026-03-31..2026-04-02');
  const sameDay = f.s.report(f.admin, { from: '2026-03-31', to: '2026-03-31' });
  assert.deepEqual(sameDay, f.s.report(f.admin, '2026-03-31'));
  assert.equal(sameDay.days[0].total, 2000);
  const empty = f.s.report(f.admin, { from: '2026-03-28', to: '2026-03-29' });
  assert.deepEqual([empty.days, empty.orders, empty.payments], [[], [], []]);
  assert.throws(
    () => f.s.report(f.employee, { from: '2026-03-31', to: '2026-04-02' }),
    (error) => error.status === 403,
  );
});

test('relatório valida datas, ordem do intervalo e meses bissextos', (t) => {
  const f = fixture(t);
  for (const period of [
    { from: '2026-04-02', to: '2026-04-01' },
    { from: '2026-02-29', to: '2026-03-01' },
    { from: '2026-03-31' },
    { to: '2026-03-31' },
    { from: '31/03/2026', to: '2026-04-01' },
    '2026-13', '2026-02-30', '0000-01-01',
  ]) assert.throws(() => f.s.report(f.admin, period), (error) => error.status === 400);
  assert.equal(f.s.report(f.admin, '2024-02').to, '2024-02-29');
  assert.equal(f.s.report(f.admin, '2026-02').to, '2026-02-28');
});

test('relatórios bloqueiam futuro pelo calendário de Maceió e permitem hoje e mês atual', (t) => {
  const f = fixture(t, '2026-04-01T00:30:00-03:00');
  assert.equal(f.s.state(f.admin).day, '2026-03-31');
  assert.equal(f.s.state(f.admin).today, '2026-04-01');
  assert.equal(f.s.report(f.admin, '2026-04-01').to, '2026-04-01');
  assert.equal(f.s.report(f.admin, '2026-04').to, '2026-04-01');
  assert.equal(f.s.report(f.admin, '2026-03').to, '2026-03-31');
  for (const period of [
    '2026-04-02', '2026-05',
    { from: '2026-03-31', to: '2026-04-02' },
    { from: '2026-04-02', to: '2026-04-02' },
  ]) assert.throws(() => f.s.report(f.admin, period),
    (error) => error.status === 400 && /futur/.test(error.message));
  f.set('2026-04-01T22:30:00-03:00');
  assert.equal(f.s.state(f.admin).today, '2026-04-01');
  assert.throws(() => f.s.report(f.admin, '2026-04-02'), /futur/);
});

test('funcionário consulta pedidos quitados de toda a equipe sem editar nem acessar relatórios', (t) => {
  const f = fixture(t);
  const createByAdmin = () => f.act(f.admin, 'open', { customer: 'João', items: f.items }).id;
  const first = createByAdmin();
  f.pay(f.admin, first, 3000, 3000);
  assert.equal(f.s.detail(first, f.employee).creator, f.admin.id);
  const open = f.open();
  const cancelled = createByAdmin(),
    line = f.s.detail(cancelled, f.admin).lines[0].id;
  f.act(f.admin, 'reduce', { id: cancelled, line, version: 0, qty: 3 });
  const deleted = createByAdmin();
  f.act(f.admin, 'deleteOrder', { id: deleted, version: 0, reason: 'Lançamento incorreto' });
  f.set('2026-03-31T23:00:00-03:00');
  const second = createByAdmin();
  f.pay(f.admin, second, 3000, 3000);
  assert.deepEqual(f.s.completed().map((order) => order.id), [second, first]);
  assert.equal(f.s.completed().every((order) => order.balance === 0), true);
  assert.equal(f.s.completed().some((order) => [open, cancelled, deleted].includes(order.id)), false);
  const order = f.s.detail(second, f.employee);
  assert.throws(() => f.act(f.employee, 'editLine', {
    id: second, line: order.lines[0].id, version: order.version, qty: 4, notes: '',
  }), /encerrado/);
  assert.throws(() => f.act(f.employee, 'deleteOrder', {
    id: second, version: order.version, reason: 'Teste',
  }), /exclusivo/);
  assert.throws(() => f.act(f.employee, 'refund', {
    id: second, payment: order.payments[0].id, amount: 500, reason: 'Teste',
  }), /exclusivo/);
  assert.throws(() => f.s.report(f.employee, '2026-03-31'), /exclusivo/);
  for (const id of [cancelled, deleted])
    assert.throws(() => f.s.detail(id, f.employee), (error) => error.status === 403);
  f.act(f.admin, 'refund', { id: second, payment: order.payments[0].id, amount: 500, reason: 'Devolução' });
  assert.deepEqual(f.s.completed().map((entry) => entry.id), [first]);
});
