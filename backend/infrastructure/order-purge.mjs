const phoneKey = (value) => String(value || '').replace(/\D/g, '');

export function purgeOrder({ get, all, run }, id) {
  const order = get('SELECT * FROM orders WHERE id=?', id);
  if (!order) throw Error('Pedido não encontrado para exclusão permanente.');

  if (get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='stock_movements'"))
    run('DELETE FROM stock_movements WHERE order_id=?', id);
  run('DELETE FROM payments WHERE order_id=? AND reversal_of IS NOT NULL', id);
  run('DELETE FROM payments WHERE order_id=?', id);
  run('DELETE FROM changes WHERE order_id=?', id);
  run('DELETE FROM lines WHERE order_id=?', id);
  run('DELETE FROM orders WHERE id=?', id);
  run('INSERT INTO recycled_order_ids(id) VALUES(?)', id);

  const phone = phoneKey(order.delivery_phone);
  if (order.order_type !== 'delivery' || !phone) return;
  const latest = all("SELECT * FROM orders WHERE order_type='delivery' ORDER BY opened DESC,id DESC")
    .find((candidate) => phoneKey(candidate.delivery_phone) === phone);
  if (!latest) {
    run('DELETE FROM delivery_customers WHERE phone=?', phone);
    return;
  }
  const neighborhood = get('SELECT id FROM delivery_neighborhoods WHERE name=? COLLATE NOCASE',
    latest.delivery_neighborhood);
  run(`INSERT INTO delivery_customers(phone,name,neighborhood_id,neighborhood,address,number,complement)
    VALUES(?,?,?,?,?,?,?) ON CONFLICT(phone) DO UPDATE SET
    name=excluded.name,neighborhood_id=excluded.neighborhood_id,
    neighborhood=excluded.neighborhood,address=excluded.address,
    number=excluded.number,complement=excluded.complement`,
  phone, latest.customer, neighborhood?.id ?? null, latest.delivery_neighborhood,
  latest.delivery_address, latest.delivery_number, latest.delivery_complement);
}
