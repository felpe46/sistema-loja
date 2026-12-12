export function inventoryRepository({ get, all, run }) {
  return {
    find: (id) => get('SELECT * FROM products WHERE id=?', id),
    configure(id, enabled, minimum) {
      run(
        'UPDATE products SET stock_enabled=?,stock_minimum=?,stock_version=stock_version+1 WHERE id=?',
        enabled ? 1 : 0,
        minimum,
        id,
      );
    },
    record(id, delta, user, at, order, reason) {
      run(
        'INSERT INTO stock_movements(product,delta,user_id,at,order_id,reason) VALUES(?,?,?,?,?,?)',
        id,
        delta,
        user,
        at,
        order,
        reason,
      );
    },
    move(id, delta, user, at, order, reason) {
      run('UPDATE products SET stock=stock+?,stock_version=stock_version+1 WHERE id=?', delta, id);
      this.record(id, delta, user, at, order, reason);
    },
    list: () =>
      all(
        'SELECT id,name,category,price,stock_enabled,stock,stock_minimum,stock_version FROM products WHERE active=1 ORDER BY category,name',
      ),
    history: () =>
      all(
        'SELECT m.*,p.name AS product_name,u.name AS operator FROM stock_movements m JOIN products p ON p.id=m.product JOIN users u ON u.id=m.user_id ORDER BY m.id DESC LIMIT 300',
      ),
  };
}
