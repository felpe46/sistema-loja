export function createRepositories({ get, all, run }) {
  const users = {
    find: (id) => get('SELECT id,role,active FROM users WHERE id=?', id),
    findLogin: (login) => get('SELECT * FROM users WHERE login=?', login),
    admin: () => get("SELECT id FROM users WHERE role='admin'"),
    add: (name, login, password, role) =>
      run('INSERT INTO users(name,login,password,role) VALUES(?,?,?,?)', name, login, password, role)
        .lastInsertRowid,
    list: () => all('SELECT id,name,login,role FROM users WHERE active=1 ORDER BY id'),
    remove: (id) => run("UPDATE users SET active=0 WHERE id=? AND role='staff' AND active=1", id).changes,
    revoke: (id) => run('DELETE FROM sessions WHERE user_id=?', id),
    purge: (now) => run('DELETE FROM sessions WHERE expires<=?', now),
    issue: (token, user, expires) => run('INSERT INTO sessions VALUES(?,?,?)', token, user, expires),
    session: (token, now) =>
      get(
        'SELECT u.id,u.name,u.login,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>? AND u.active=1',
        token,
        now,
      ),
    logout: (token) => run('DELETE FROM sessions WHERE token=?', token),
  };
  const products = {
    list: () =>
      all(
        'SELECT id,name,category,price FROM products WHERE active=1 ORDER BY category,name',
      ),
    find: (id) => get('SELECT * FROM products WHERE id=? AND active=1', id),
    save: (id, name, category, price) =>
      id
        ? run(
            'UPDATE products SET name=?,category=?,price=? WHERE id=? AND active=1',
            name,
            category,
            price,
            id,
          ).changes
        : run('INSERT INTO products(name,category,price) VALUES(?,?,?)', name, category, price)
            .lastInsertRowid,
    remove: (id) => run('UPDATE products SET active=0 WHERE id=? AND active=1', id).changes,
  };
  const days = {
    current: () => get('SELECT day FROM days WHERE closed IS NULL')?.day,
    add: (day) => run('INSERT INTO days(day) VALUES(?)', day),
    close: (day, at, mode, user = null) =>
      run('UPDATE days SET closed=?,mode=?,by_user=? WHERE day=?', at, mode, user, day),
    last: (day) => get('SELECT coalesce(max(id),0) AS id FROM payments WHERE day=?', day).id,
    totals: (from, to) =>
      all(
        `SELECT d.*,u.name AS operator,coalesce(sum(p.amount),0) AS total,
      coalesce(sum(CASE WHEN p.method='Dinheiro' THEN p.amount ELSE 0 END),0) AS cash,
      coalesce(sum(CASE WHEN p.method='Pix' THEN p.amount ELSE 0 END),0) AS pix,
      coalesce(sum(CASE WHEN p.method='Cartão' THEN p.amount ELSE 0 END),0) AS card
      FROM days d LEFT JOIN users u ON d.by_user=u.id LEFT JOIN payments p ON p.day=d.day WHERE d.day BETWEEN ? AND ? GROUP BY d.day ORDER BY d.day DESC`,
        from,
        to,
      ),
  };
  const orders = {
    summary: (id) => get('SELECT *,total-paid AS balance FROM summaries WHERE id=?', id),
    open: () =>
      all(
        "SELECT *,total-paid AS balance FROM summaries WHERE status='open' ORDER BY opened DESC,id DESC",
      ),
    completed: () =>
      all(
        "SELECT *,total-paid AS balance FROM summaries WHERE status='closed' ORDER BY finished DESC,id DESC",
      ),
    closed: (from, to) =>
      all(
        "SELECT * FROM summaries WHERE status='closed' AND finish_day BETWEEN ? AND ? ORDER BY finished DESC",
        from,
        to,
      ),
    lines: (id) => all('SELECT * FROM lines WHERE order_id=? AND qty>0 ORDER BY id', id),
    payments: (id) =>
      all(
        'SELECT p.*,u.name AS operator FROM payments p JOIN users u ON u.id=p.user_id WHERE order_id=? ORDER BY p.id',
        id,
      ),
    changes: (id) =>
      all(
        'SELECT c.*,u.name AS operator FROM changes c JOIN users u ON u.id=c.user_id WHERE order_id=? ORDER BY c.id DESC',
        id,
      ),
    participated: (id, user) => get('SELECT id FROM payments WHERE order_id=? AND user_id=?', id, user),
    create: (customer, user, at) =>
      run('INSERT INTO orders(customer,creator,opened) VALUES(?,?,?)', customer, user, at)
        .lastInsertRowid,
    addLine: (id, product, name, price, qty, notes) =>
      run(
        'INSERT INTO lines(order_id,product,name,price,qty,notes) VALUES(?,?,?,?,?,?) ON CONFLICT(order_id,product,name,price,notes) DO UPDATE SET qty=qty+excluded.qty',
        id,
        product,
        name,
        price,
        qty,
        notes,
      ),
    line: (line, id) => get('SELECT * FROM lines WHERE id=? AND order_id=? AND qty>0', line, id),
    otherLine: (line, notes) =>
      get(
        'SELECT * FROM lines WHERE order_id=? AND product=? AND name=? AND price=? AND notes=? AND id<>?',
        line.order_id,
        line.product,
        line.name,
        line.price,
        notes,
        line.id,
      ),
    replaceLine: (id, qty, notes) => run('UPDATE lines SET qty=?,notes=? WHERE id=?', qty, notes, id),
    increaseLine: (id, qty) => run('UPDATE lines SET qty=qty+? WHERE id=?', qty, id),
    rename: (id, name) => run('UPDATE orders SET customer=? WHERE id=?', name, id),
    status: (id, status, at, day) =>
      run(
        'UPDATE orders SET version=version+1,status=?,finished=?,finish_day=? WHERE id=?',
        status,
        at,
        day,
        id,
      ),
    log: (id, user, at, description, reason = null) =>
      run(
        'INSERT INTO changes(order_id,user_id,at,description,reason) VALUES(?,?,?,?,?)',
        id,
        user,
        at,
        description,
        reason,
      ),
    hasPayment: (id) => get('SELECT id FROM payments WHERE order_id=? LIMIT 1', id),
    payment: (payment, id) =>
      get('SELECT * FROM payments WHERE id=? AND order_id=? AND amount>0', payment, id),
    remaining: (payment) =>
      get(
        'SELECT amount+coalesce((SELECT sum(amount) FROM payments WHERE reversal_of=p.id),0) AS amount FROM payments p WHERE id=?',
        payment,
      ).amount,
    addPayment: (id, user, day, at, method, amount, reversal = null, reason = null) =>
      run(
        'INSERT INTO payments(order_id,user_id,day,at,method,amount,reversal_of,reason) VALUES(?,?,?,?,?,?,?,?)',
        id,
        user,
        day,
        at,
        method,
        amount,
        reversal,
        reason,
      ),
    receipts: (id) =>
      all(
        'SELECT p.*,p.amount+coalesce((SELECT sum(r.amount) FROM payments r WHERE r.reversal_of=p.id),0) AS remaining FROM payments p WHERE p.order_id=? AND p.amount>0',
        id,
      ),
    periodPayments: (from, to) =>
      all(
        'SELECT p.*,o.customer,u.name AS operator FROM payments p JOIN orders o ON o.id=p.order_id JOIN users u ON u.id=p.user_id WHERE p.day BETWEEN ? AND ? ORDER BY p.at DESC,p.id DESC',
        from,
        to,
      ),
  };
  const requests = {
    find: (user, key) => get('SELECT * FROM requests WHERE user_id=? AND key=?', user, key),
    save: (user, key, signature, result) =>
      run('INSERT INTO requests VALUES(?,?,?,?)', user, key, signature, JSON.stringify(result)),
  };
  return { users, products, days, orders, requests };
}
