import { DatabaseSync } from 'node:sqlite';
export function openDatabase(file) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, login TEXT NOT NULL UNIQUE, password TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','staff')));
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
    if (!all('PRAGMA table_info(products)').some((column) => column.name === 'stock_enabled')) {
      db.exec(`ALTER TABLE products ADD COLUMN stock_enabled INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE products ADD COLUMN stock INTEGER NOT NULL DEFAULT 0 CHECK(stock>=0);
      ALTER TABLE products ADD COLUMN stock_minimum INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE products ADD COLUMN stock_version INTEGER NOT NULL DEFAULT 0;`);
    }
    db.exec(`CREATE TABLE IF NOT EXISTS stock_movements(id INTEGER PRIMARY KEY,product INTEGER NOT NULL REFERENCES products,delta INTEGER NOT NULL,user_id INTEGER NOT NULL REFERENCES users,at INTEGER NOT NULL,order_id INTEGER REFERENCES orders,reason TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS stock_order ON stock_movements(order_id,product);`);
  });

  return { db, get, all, run, tx };
}
