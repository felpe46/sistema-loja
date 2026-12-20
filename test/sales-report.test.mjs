import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeSales } from '../backend/domain/sales-report.mjs';

test('vendas usam o dia da finalização e não duplicam parcelas já registradas', () => {
  const days = [{ day: '2026-12-14' }, { day: '2026-12-13' }];
  const orders = [
    { id: 1, finish_day: '2026-12-13', order_type: 'local', total: 1000 },
    { id: 2, finish_day: '2026-12-14', order_type: 'delivery', total: 1400,
      delivery_payment_method: 'Dinheiro' },
    { id: 3, finish_day: '2026-12-14', order_type: 'delivery', total: 2000,
      delivery_payment_method: 'Cartão' },
  ];
  const payments = [
    { order_id: 1, method: 'Pix', amount: 600 },
    { order_id: 1, method: 'Dinheiro', amount: 400 },
    { order_id: 2, method: 'Pix', amount: 500 },
    { order_id: 3, method: 'Cartão', amount: 2500 },
    { order_id: 3, method: 'Cartão', amount: -500 },
  ];
  const sales = summarizeSales(days, orders, payments);
  assert.deepEqual([sales.total, sales.cash, sales.pix, sales.card, sales.unclassified],
    [4400, 1300, 1100, 2000, 0]);
  assert.deepEqual(sales.days.map(({ day, total }) => [day, total]),
    [['2026-12-14', 3400], ['2026-12-13', 1000]]);
  assert.equal(sales.cash + sales.pix + sales.card + sales.unclassified, sales.total);
});

test('delivery antigo sem forma combinada aparece como não informado', () => {
  const sales = summarizeSales([{ day: '2026-12-14' }], [
    { id: 1, finish_day: '2026-12-14', order_type: 'delivery', total: 1500,
      delivery_payment_method: '' },
  ], []);
  assert.equal(sales.total, 1500);
  assert.equal(sales.unclassified, 1500);
});
