import { purgeOrder } from './order-purge.mjs';

export function createRepositories({ get, all, run }) {
  const users = {
    find: (id) => get('SELECT id,role,active FROM users WHERE id=?', id),
    upgrade: (id, hash) => run('UPDATE users SET password=? WHERE id=?', hash, id),
    findLogin: (login) => get('SELECT * FROM users WHERE login=?', login),
    admin: () => get("SELECT id FROM users WHERE role='admin'"),
    add: (name, login, password, role) =>
      run('INSERT INTO users(name,login,password,role) VALUES(?,?,?,?)', name, login, password, role)
        .lastInsertRowid,
    list: (active = 1) => all('SELECT id,name,login,role,email FROM users WHERE active=? ORDER BY id', active)
      .map(({ email, ...user }) => ({ ...user, ...(user.role === 'admin' && email ? { email } : {}) })),
    reactivate: (id, password) => run(
      "UPDATE users SET password=?,active=1 WHERE id=? AND role='staff' AND active=0", password, id,
    ).changes,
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
    summary: (id) => get("SELECT *,CASE WHEN order_type='delivery' THEN 0 ELSE total-paid END AS balance FROM summaries WHERE id=?", id),
    open: () =>
      all(
        "SELECT *,CASE WHEN order_type='delivery' THEN 0 ELSE total-paid END AS balance FROM summaries WHERE status='open' ORDER BY opened DESC,id DESC",
      ),
    completed: () =>
      all(
        "SELECT *,CASE WHEN order_type='delivery' THEN 0 ELSE total-paid END AS balance FROM summaries WHERE status='closed' ORDER BY finished DESC,id DESC LIMIT 50",
      ),
    history: (query, page, size) => {
      const number = query.replace(/^#/, '');
      const filter = query
        ? "status='closed' AND (instr(search_normalize(customer),search_normalize(?))>0 OR (?<>'' AND instr(CAST(coalesce(order_number,id) AS TEXT),?)>0))"
        : "status='closed'";
      const values = query ? [query, number, number] : [];
      const total = get('SELECT count(*) AS total FROM orders WHERE ' + filter, ...values).total;
      const rows = all(`SELECT id,order_number,customer,creator_name,order_type,dispatched_at,finish_day,total
        FROM summaries WHERE id IN (SELECT id FROM orders WHERE ${filter}
          ORDER BY finished DESC,id DESC LIMIT ? OFFSET ?) ORDER BY finished DESC,id DESC`,
        ...values, size, (page - 1) * size);
      return { items: rows, total, page, pageSize: size };
    },
    reportSize: (from, to, limit) => ({
      orders: get("SELECT count(*) AS n FROM (SELECT id FROM orders WHERE status='closed' AND finish_day BETWEEN ? AND ? LIMIT ?)", from, to, limit + 1).n,
      payments: get('SELECT count(*) AS n FROM (SELECT id FROM payments WHERE day BETWEEN ? AND ? LIMIT ?)', from, to, limit + 1).n,
      salePayments: get("SELECT count(*) AS n FROM (SELECT p.id FROM payments p JOIN orders o ON o.id=p.order_id WHERE o.status='closed' AND o.finish_day BETWEEN ? AND ? LIMIT ?)", from, to, limit + 1).n,
    }),
    board: (day) => ({
      orders: all(`SELECT id,order_number,customer,order_type,opened,creator_name,version,
          delivery_phone,delivery_address,delivery_number,delivery_complement,delivery_neighborhood,
          total,paid,CASE WHEN order_type='delivery' THEN 0 ELSE total-paid END AS balance
        FROM summaries WHERE status='open' ORDER BY opened DESC,id DESC`),
      dispatched: all(`SELECT id,order_number,customer,dispatched_at,delivery_address,
          delivery_number,delivery_neighborhood,total
        FROM summaries WHERE status='closed' AND order_type='delivery'
          AND dispatched_at IS NOT NULL AND finish_day=? ORDER BY dispatched_at DESC,id DESC`, day),
    }),
    dispatched: (day) => all(
      "SELECT *,0 AS balance FROM summaries WHERE status='closed' AND order_type='delivery' AND dispatched_at IS NOT NULL AND finish_day=? ORDER BY dispatched_at DESC,id DESC",
      day,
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
    create: (customer, user, at, day, type, phone, address, number, complement, neighborhood, fee, paymentMethod, change) => {
      const available = get('SELECT id FROM recycled_order_ids ORDER BY id LIMIT 1')?.id ?? null;
      const orderNumber = get('SELECT coalesce(max(order_number),0)+1 AS number FROM orders WHERE order_day=?', day).number;
      const id = run(`INSERT INTO orders(id,customer,creator,opened,order_type,delivery_phone,delivery_address,
        delivery_number,delivery_complement,delivery_neighborhood,delivery_fee,delivery_payment_method,delivery_change,
        order_day,order_number) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      available, customer, user, at, type, phone, address, number, complement, neighborhood, fee, paymentMethod, change,
      day, orderNumber)
        .lastInsertRowid;
      if (available !== null) run('DELETE FROM recycled_order_ids WHERE id=?', available);
      return id;
    },
    purge: (id) => purgeOrder({ get, all, run }, id),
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
    setDeliveryChange: (id, change) => run('UPDATE orders SET delivery_change=? WHERE id=?', change, id),
    status: (id, status, at, day) =>
      run(
        'UPDATE orders SET version=version+1,status=?,finished=?,finish_day=? WHERE id=?',
        status,
        at,
        day,
        id,
      ),
    dispatch: (id, message, at, day) => run(`UPDATE orders SET status='closed',version=version+1,
      finished=?,finish_day=?,dispatched_at=?,dispatch_message=? WHERE id=?`, at, day, at, message, id),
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
        'SELECT p.*,o.customer,o.order_type,u.name AS operator FROM payments p JOIN orders o ON o.id=p.order_id JOIN users u ON u.id=p.user_id WHERE p.day BETWEEN ? AND ? ORDER BY p.at DESC,p.id DESC',
        from,
        to,
      ),
    salePayments: (from, to) => all(`SELECT p.order_id,p.method,sum(p.amount) AS amount
      FROM payments p JOIN orders o ON o.id=p.order_id
      WHERE o.status='closed' AND o.finish_day BETWEEN ? AND ?
      GROUP BY p.order_id,p.method`, from, to),
  };
  const requests = {
    find: (user, key) => get('SELECT * FROM requests WHERE user_id=? AND key=?', user, key),
    save: (user, key, signature, result) =>
      run('INSERT INTO requests VALUES(?,?,?,?)', user, key, signature, JSON.stringify(result)),
  };
  const delivery = {
    customer: (phone) => get('SELECT * FROM delivery_customers WHERE phone=?', phone),
    saveCustomer: (customer) => run(`INSERT INTO delivery_customers(phone,name,neighborhood_id,neighborhood,address,number,complement)
      VALUES(?,?,?,?,?,?,?) ON CONFLICT(phone) DO UPDATE SET
      name=excluded.name,neighborhood_id=excluded.neighborhood_id,
      neighborhood=excluded.neighborhood,address=excluded.address,
      number=excluded.number,complement=excluded.complement`,
      customer.phone, customer.name, customer.neighborhood_id, customer.neighborhood,
      customer.address, customer.number, customer.complement),
    neighborhoods: () => all('SELECT id,name,delivery_fee FROM delivery_neighborhoods ORDER BY name COLLATE NOCASE'),
    streets: () => all('SELECT id,neighborhood_id,name FROM delivery_streets ORDER BY name COLLATE NOCASE'),
    neighborhood: (id) => get('SELECT * FROM delivery_neighborhoods WHERE id=?', id),
    street: (id) => get('SELECT * FROM delivery_streets WHERE id=?', id),
    neighborhoodByName: (name) => get('SELECT id FROM delivery_neighborhoods WHERE name=? COLLATE NOCASE', name),
    streetByName: (neighborhood, name) => get('SELECT id FROM delivery_streets WHERE neighborhood_id=? AND name=? COLLATE NOCASE', neighborhood, name),
    addNeighborhood: (name, fee) => run('INSERT INTO delivery_neighborhoods(name,delivery_fee) VALUES(?,?)', name, fee).lastInsertRowid,
    renameNeighborhood: (id, name, fee) => run('UPDATE delivery_neighborhoods SET name=?,delivery_fee=? WHERE id=?', name, fee, id),
    removeNeighborhood: (id) => { run('DELETE FROM delivery_streets WHERE neighborhood_id=?', id); run('DELETE FROM delivery_neighborhoods WHERE id=?', id); },
    addStreet: (id, name) => run('INSERT INTO delivery_streets(neighborhood_id,name) VALUES(?,?)', id, name).lastInsertRowid,
    renameStreet: (id, name) => run('UPDATE delivery_streets SET name=? WHERE id=?', name, id),
    removeStreet: (id) => run('DELETE FROM delivery_streets WHERE id=?', id),
  };
  const settings = {
    get: (key) => get('SELECT value FROM app_settings WHERE key=?', key)?.value,
    set: (key, value) => run('INSERT INTO app_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, value),
  };
  return { users, products, days, orders, requests, delivery, settings };
}
