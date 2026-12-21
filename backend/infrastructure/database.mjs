import { DatabaseSync } from 'node:sqlite';
import { purgeOrder } from './order-purge.mjs';
import { naturalDay } from '../domain/business-day.mjs';
export function openDatabase(file) {
  const db = new DatabaseSync(file);
  db.function('search_normalize', { deterministic: true }, (value) => String(value ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').trim());
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, login TEXT NOT NULL UNIQUE, password TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','staff')),active INTEGER NOT NULL DEFAULT 1);
    CREATE UNIQUE INDEX IF NOT EXISTS single_admin ON users(role) WHERE role='admin';
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users,expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY,name TEXT NOT NULL,category TEXT NOT NULL,price INTEGER NOT NULL CHECK(price>0),active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS days(day TEXT PRIMARY KEY,closed INTEGER,mode TEXT,by_user INTEGER REFERENCES users);
    CREATE UNIQUE INDEX IF NOT EXISTS single_open_day ON days((1)) WHERE closed IS NULL;
    CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY,customer TEXT NOT NULL,creator INTEGER NOT NULL REFERENCES users,opened INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'open',finished INTEGER,finish_day TEXT REFERENCES days,version INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS lines(id INTEGER PRIMARY KEY,order_id INTEGER NOT NULL REFERENCES orders,product INTEGER NOT NULL REFERENCES products,name TEXT NOT NULL,price INTEGER NOT NULL,qty INTEGER NOT NULL CHECK(qty>=0),UNIQUE(order_id,product,name,price));
    CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY,order_id INTEGER NOT NULL REFERENCES orders,user_id INTEGER NOT NULL REFERENCES users,day TEXT NOT NULL REFERENCES days,at INTEGER NOT NULL,method TEXT NOT NULL CHECK(method IN ('Dinheiro','Pix','Cartão')),amount INTEGER NOT NULL CHECK(amount!=0),reversal_of INTEGER REFERENCES payments,reason TEXT);
    CREATE TABLE IF NOT EXISTS changes(id INTEGER PRIMARY KEY,order_id INTEGER NOT NULL REFERENCES orders,user_id INTEGER NOT NULL REFERENCES users,at INTEGER NOT NULL,description TEXT NOT NULL,reason TEXT);
    CREATE TABLE IF NOT EXISTS requests(user_id INTEGER NOT NULL REFERENCES users,key TEXT NOT NULL,signature TEXT NOT NULL,result TEXT NOT NULL,PRIMARY KEY(user_id,key));
    CREATE INDEX IF NOT EXISTS order_status ON orders(status,opened);
    CREATE INDEX IF NOT EXISTS order_finish ON orders(finish_day);
    CREATE INDEX IF NOT EXISTS order_history ON orders(status,finished DESC,id DESC);
    CREATE INDEX IF NOT EXISTS payments_order ON payments(order_id);
    CREATE INDEX IF NOT EXISTS payments_day ON payments(day);
    CREATE VIEW IF NOT EXISTS summaries AS SELECT o.*,u.name AS creator_name,
      coalesce((SELECT sum(l.price*l.qty) FROM lines l WHERE l.order_id=o.id),0) AS total,
      coalesce((SELECT sum(p.amount) FROM payments p WHERE p.order_id=o.id),0) AS paid
      FROM orders o JOIN users u ON u.id=o.creator;
  `);
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  function tx(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
  tx(() => {
    if (!all('PRAGMA table_info(users)').some((column) => column.name === 'active'))
      db.exec('ALTER TABLE users ADD COLUMN active INTEGER NOT NULL DEFAULT 1');
    if (!all('PRAGMA table_info(lines)').some((column) => column.name === 'notes')) {
      db.exec(`
        DROP VIEW summaries;
        CREATE TABLE lines_with_notes(id INTEGER PRIMARY KEY,order_id INTEGER NOT NULL REFERENCES orders,
          product INTEGER NOT NULL REFERENCES products,name TEXT NOT NULL,price INTEGER NOT NULL,
          qty INTEGER NOT NULL CHECK(qty>=0),notes TEXT NOT NULL DEFAULT '',
          UNIQUE(order_id,product,name,price,notes));
        INSERT INTO lines_with_notes(id,order_id,product,name,price,qty)
          SELECT id,order_id,product,name,price,qty FROM lines;
        DROP TABLE lines;
        ALTER TABLE lines_with_notes RENAME TO lines;
        CREATE VIEW summaries AS SELECT o.*,u.name AS creator_name,
          coalesce((SELECT sum(l.price*l.qty) FROM lines l WHERE l.order_id=o.id),0) AS total,
          coalesce((SELECT sum(p.amount) FROM payments p WHERE p.order_id=o.id),0) AS paid
          FROM orders o JOIN users u ON u.id=o.creator;
      `);
    }
  });
  tx(() => {
    const addColumns = (table, columns) => {
      const current = new Set(all('PRAGMA table_info(' + table + ')').map((column) => column.name));
      for (const [name, definition] of Object.entries(columns))
        if (!current.has(name)) db.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + name + ' ' + definition);
    };
    addColumns('users', {
      must_change: 'INTEGER NOT NULL DEFAULT 1', temp_expires: 'INTEGER', password_changed: 'INTEGER NOT NULL DEFAULT 0',
      email: 'TEXT', totp_enabled: 'INTEGER NOT NULL DEFAULT 0', totp_secret: 'TEXT', totp_last_counter: 'INTEGER NOT NULL DEFAULT -1',
    });
    addColumns('orders', {
      order_type: "TEXT NOT NULL DEFAULT 'local'", delivery_phone: "TEXT NOT NULL DEFAULT ''",
      delivery_address: "TEXT NOT NULL DEFAULT ''",
      delivery_number: "TEXT NOT NULL DEFAULT ''", delivery_complement: "TEXT NOT NULL DEFAULT ''",
      delivery_neighborhood: "TEXT NOT NULL DEFAULT ''",
      delivery_payment_method: "TEXT NOT NULL DEFAULT ''",
      delivery_change: 'INTEGER NOT NULL DEFAULT 0 CHECK(delivery_change>=0)',
      delivery_fee: 'INTEGER NOT NULL DEFAULT 0 CHECK(delivery_fee>=0)',
      dispatched_at: 'INTEGER', dispatch_message: "TEXT NOT NULL DEFAULT ''",
    });
    addColumns('sessions', {
      id: 'TEXT', created: 'INTEGER NOT NULL DEFAULT 0', last_activity: 'INTEGER NOT NULL DEFAULT 0',
      reauthenticated: 'INTEGER NOT NULL DEFAULT 0', ip: "TEXT NOT NULL DEFAULT ''",
      user_agent: "TEXT NOT NULL DEFAULT ''", device: "TEXT NOT NULL DEFAULT ''",
    });
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS sessions_id ON sessions(id);
      CREATE TABLE IF NOT EXISTS delivery_neighborhoods(id INTEGER PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE);
      CREATE TABLE IF NOT EXISTS delivery_streets(id INTEGER PRIMARY KEY, neighborhood_id INTEGER NOT NULL REFERENCES delivery_neighborhoods(id),
        name TEXT NOT NULL COLLATE NOCASE, UNIQUE(neighborhood_id,name));
      CREATE TABLE IF NOT EXISTS delivery_customers(phone TEXT PRIMARY KEY, name TEXT NOT NULL,
        neighborhood_id INTEGER, neighborhood TEXT NOT NULL, address TEXT NOT NULL,
        number TEXT NOT NULL, complement TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS app_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS security_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS recycled_order_ids(id INTEGER PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS security_challenges(token TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users,
        kind TEXT NOT NULL,secret TEXT,expires INTEGER NOT NULL,password_version INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS email_delivery_limits(user_id INTEGER PRIMARY KEY REFERENCES users,
        next_allowed INTEGER NOT NULL);
      INSERT INTO email_delivery_limits(user_id,next_allowed)
        SELECT user_id,MAX(expires) FROM security_challenges
        WHERE kind IN ('login-email','reauth-email','password-reset') GROUP BY user_id
        ON CONFLICT(user_id) DO UPDATE SET next_allowed=MAX(email_delivery_limits.next_allowed,excluded.next_allowed);
      CREATE TABLE IF NOT EXISTS mfa_browsers(user_id INTEGER NOT NULL REFERENCES users,device TEXT NOT NULL,
        token_hash TEXT NOT NULL,expires INTEGER NOT NULL,PRIMARY KEY(user_id,device));
      CREATE TRIGGER IF NOT EXISTS forget_mfa_browsers AFTER UPDATE OF password,totp_secret,active ON users
        BEGIN DELETE FROM mfa_browsers WHERE user_id=NEW.id; END;
      CREATE TABLE IF NOT EXISTS recovery_codes(user_id INTEGER NOT NULL REFERENCES users,hash TEXT NOT NULL,
        used INTEGER,PRIMARY KEY(user_id,hash));
      CREATE TABLE IF NOT EXISTS login_limits(key TEXT PRIMARY KEY,attempts INTEGER NOT NULL,
        started INTEGER NOT NULL,blocked_until INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS security_events(id INTEGER PRIMARY KEY,at INTEGER NOT NULL,
        actor INTEGER REFERENCES users,target INTEGER REFERENCES users,event TEXT NOT NULL,
        success INTEGER NOT NULL,ip TEXT NOT NULL,device TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS security_events_at ON security_events(at);
    `);
    addColumns('security_challenges', { attempts: 'INTEGER NOT NULL DEFAULT 0' });
    if (!get("SELECT value FROM security_meta WHERE key='admin_email_only_v1'")) {
      run("UPDATE users SET email=NULL WHERE role='staff'");
      run(`DELETE FROM security_challenges WHERE user_id IN (SELECT id FROM users WHERE role='staff')
        AND kind IN ('password-reset','post-reset-login','login-email','reauth-email')`);
      run("DELETE FROM email_delivery_limits WHERE user_id IN (SELECT id FROM users WHERE role='staff')");
      run("INSERT INTO security_meta(key,value) VALUES('admin_email_only_v1','1')");
    }
    addColumns('delivery_neighborhoods', {
      delivery_fee: 'INTEGER NOT NULL DEFAULT 0 CHECK(delivery_fee>=0)',
    });
    if (!get("SELECT value FROM security_meta WHERE key='delivery_customers_v1'")) {
      for (const order of all(`SELECT customer,delivery_phone,delivery_neighborhood,delivery_address,
        delivery_number,delivery_complement FROM orders
        WHERE order_type='delivery' ORDER BY id`)) {
        const phone = order.delivery_phone.replace(/\D/g, '');
        if (!/^\d{10,11}$/.test(phone)) continue;
        const neighborhood = get('SELECT id FROM delivery_neighborhoods WHERE name=? COLLATE NOCASE',
          order.delivery_neighborhood);
        run(`INSERT INTO delivery_customers(phone,name,neighborhood_id,neighborhood,address,number,complement)
          VALUES(?,?,?,?,?,?,?) ON CONFLICT(phone) DO UPDATE SET
          name=excluded.name,neighborhood_id=excluded.neighborhood_id,
          neighborhood=excluded.neighborhood,address=excluded.address,
          number=excluded.number,complement=excluded.complement`,
          phone, order.customer, neighborhood?.id ?? null, order.delivery_neighborhood,
          order.delivery_address, order.delivery_number, order.delivery_complement);
      }
      run("INSERT INTO security_meta(key,value) VALUES('delivery_customers_v1','1')");
    }
    db.exec(`
      DROP VIEW summaries;
      CREATE VIEW summaries AS SELECT o.*,u.name AS creator_name,
        coalesce((SELECT sum(l.price*l.qty) FROM lines l WHERE l.order_id=o.id),0) +
          CASE WHEN EXISTS (SELECT 1 FROM lines l WHERE l.order_id=o.id AND l.qty>0)
            THEN o.delivery_fee ELSE 0 END AS total,
        coalesce((SELECT sum(p.amount) FROM payments p WHERE p.order_id=o.id),0) AS paid
      FROM orders o JOIN users u ON u.id=o.creator;
    `);
    if (!get("SELECT value FROM security_meta WHERE key='account_security_v1'")) {
      run('DELETE FROM sessions');
      run("INSERT INTO security_meta VALUES('account_security_v1','1')");
    }
    if (!get("SELECT value FROM security_meta WHERE key='permanent_order_deletion_v1'")) {
      for (const order of all("SELECT id FROM orders WHERE status='deleted' ORDER BY id"))
        purgeOrder({ get, all, run }, order.id);
      run("INSERT INTO security_meta(key,value) VALUES('permanent_order_deletion_v1','1')");
    }
  });
  tx(() => {
    const columns = new Set(all('PRAGMA table_info(orders)').map((column) => column.name));
    if (!columns.has('order_day')) db.exec('ALTER TABLE orders ADD COLUMN order_day TEXT');
    if (!columns.has('order_number')) db.exec('ALTER TABLE orders ADD COLUMN order_number INTEGER');
    for (const order of all('SELECT id,opened FROM orders WHERE order_day IS NULL OR order_number IS NULL'))
      run('UPDATE orders SET order_day=?,order_number=? WHERE id=?', naturalDay(order.opened), order.id, order.id);
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS order_day_number ON orders(order_day,order_number)');
    db.exec(`
      CREATE TABLE IF NOT EXISTS print_jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        actor INTEGER NOT NULL REFERENCES users(id),
        original_id INTEGER,
        kind TEXT NOT NULL CHECK(kind IN ('initial','addition','copy')),
        payload TEXT NOT NULL,
        created INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sending','sent','failed','uncertain')),
        attempts INTEGER NOT NULL DEFAULT 0,
        next_attempt INTEGER NOT NULL DEFAULT 0,
        destination TEXT,
        error TEXT,
        resolved INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS print_order ON print_jobs(order_id,id);
      CREATE INDEX IF NOT EXISTS print_pending ON print_jobs(status,id);
    `);
  });
  return { db, get, all, run, tx };
}
