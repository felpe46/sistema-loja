const keys = { Dinheiro: 'cash', Pix: 'pix', Cartão: 'card' };

const emptyTotals = () => ({ total: 0, cash: 0, pix: 0, card: 0, unclassified: 0 });

// Uma venda pertence ao dia em que o pedido foi finalizado. Recebimentos podem
// pertencer a outros dias e permanecem no relatório de caixa separadamente.
export function summarizeSales(days, orders, payments) {
  const byDay = new Map(days.map(({ day }) => [day, { day, ...emptyTotals() }]));
  const byOrder = new Map();
  for (const payment of payments) {
    const amounts = byOrder.get(payment.order_id) || emptyTotals();
    amounts[keys[payment.method]] += payment.amount;
    byOrder.set(payment.order_id, amounts);
  }
  const total = emptyTotals();
  for (const order of orders) {
    const day = byDay.get(order.finish_day);
    if (!day) continue;
    const amounts = byOrder.get(order.id) || emptyTotals();
    const recorded = amounts.cash + amounts.pix + amounts.card;
    const remainder = order.total - recorded;
    if (remainder !== 0) {
      const key = order.order_type === 'delivery' ? keys[order.delivery_payment_method] : null;
      amounts[key || 'unclassified'] += remainder;
    }
    day.total += order.total;
    total.total += order.total;
    for (const key of ['cash', 'pix', 'card', 'unclassified']) {
      day[key] += amounts[key];
      total[key] += amounts[key];
    }
  }
  return { ...total, days: [...byDay.values()] };
}
