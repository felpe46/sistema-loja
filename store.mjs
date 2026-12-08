import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

process.env.TZ = 'America/Maceio';
export class Problem extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
export function check(ok, message, status) {
  if (!ok) throw new Problem(message, status);
}
const pad = (n) => String(n).padStart(2, '0');
function dayKey(d) {
  return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-');
}
function cutoff(day) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d + 1, 1).getTime();
}
function naturalDay(now) {
  const d = new Date(now);
  if (d.getHours() < 1) d.setDate(d.getDate() - 1);
  return dayKey(d);
}
function field(v, label, max = 80) {
  check(
    typeof v === 'string' && v.trim().length && v.trim().length <= max,
    'Confira o campo ' + label + '.',
  );
  return v.trim();
}
function integer(v, min = 1, max = 99999999) {
  check(Number.isSafeInteger(v) && v >= min && v <= max, 'Valor ou quantidade inválida.');
  return v;
}
function admin(u) {
  check(u?.role === 'admin', 'Acesso exclusivo da administração.', 403);
}
const digest = (s) => createHash('sha256').update(s).digest('hex');
function protect(password) {
  check(
    typeof password === 'string' && password.length >= 8 && password.length <= 128,
    'Use uma senha de 8 a 128 caracteres.',
  );
  const salt = randomBytes(16).toString('hex');
  return salt + '.' + scryptSync(password, salt, 64).toString('hex');
}
function publicUser(u) {
  return { id: u.id, name: u.name, login: u.login, role: u.role };
}

export function openStore(file, clock = Date.now) {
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
  function active(now) {
    const day = naturalDay(now);
    const previous = get('SELECT day FROM days WHERE closed IS NULL')?.day;
    if (previous && previous >= day) return previous;
    if (previous)
      run("UPDATE days SET closed=?,mode='automatic' WHERE day=?", cutoff(previous), previous);
    run('INSERT INTO days(day) VALUES(?)', day);
    return day;
  }
  const tick = () => tx(() => active(clock()));
  function addUser(d, role) {
    const name = field(d.name, 'nome');
    const login = field(d.login, 'usuário', 40).toLowerCase();
    check(
      /^[a-z0-9._-]{2,40}$/.test(login),
      'Use de 2 a 40 letras sem acento, números, pontos, hífens ou sublinhados no usuário.',
    );
    check(!get('SELECT id FROM users WHERE login=?', login), 'Esse usuário já está cadastrado.', 409);
    const id = run(
      'INSERT INTO users(name,login,password,role) VALUES(?,?,?,?)',
      name,
      login,
      protect(d.password),
      role,
    ).lastInsertRowid;
    return publicUser({ id, name, login, role });
  }
  const initialized = () => Boolean(get("SELECT id FROM users WHERE role='admin'"));
  function setup(data) {
    return tx(() => {
      check(!initialized(), 'A conta administrativa já existe.', 409);
      return addUser(data, 'admin');
    });
  }
  function login(data) {
    const u = get('SELECT * FROM users WHERE login=?', String(data.login).trim().toLowerCase());
    const [salt, hash] = (u?.password || '00000000000000000000000000000000.' + '0'.repeat(128)).split(
      '.',
    );
    const valid = timingSafeEqual(
      scryptSync(String(data.password).slice(0, 129), salt, 64),
      Buffer.from(hash, 'hex'),
    );
    check(u && valid, 'Usuário ou senha incorretos.', 401);
    return publicUser(u);
  }
  function issue(id) {
    const token = randomBytes(32).toString('hex');
    run('DELETE FROM sessions WHERE expires<=?', clock());
    run('INSERT INTO sessions VALUES(?,?,?)', digest(token), id, clock() + 16 * 3600000);
    return token;
  }
  const session = (token) =>
    get(
      'SELECT u.id,u.name,u.login,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?',
      digest(token),
      clock(),
    );
  const logout = (token) => run('DELETE FROM sessions WHERE token=?', digest(token));
  function summary(id) {
    const o = get('SELECT * FROM summaries WHERE id=?', integer(id));
    check(o, 'Pedido não encontrado.', 404);
    return { ...o, balance: o.total - o.paid };
  }
  function detail(id, u) {
    const o = summary(id);
    check(
      o.status === 'open' ||
        u.role === 'admin' ||
        o.creator === u.id ||
        get('SELECT id FROM payments WHERE order_id=? AND user_id=?', id, u.id),
      'Pedido indisponível.',
      403,
    );
    return {
      ...o,
      lines: all('SELECT * FROM lines WHERE order_id=? AND qty>0 ORDER BY id', id),
      payments: all(
        'SELECT p.*,u.name AS operator FROM payments p JOIN users u ON u.id=p.user_id WHERE order_id=? ORDER BY p.id',
        id,
      ),
      changes: all(
        'SELECT c.*,u.name AS operator FROM changes c JOIN users u ON u.id=c.user_id WHERE order_id=? ORDER BY c.id DESC',
        id,
      ),
    };
  }
  function state(u) {
    const day = tick();
    return {
      user: u,
      day,
      canClose: day === naturalDay(clock()),
      products: all('SELECT id,name,category,price FROM products WHERE active=1 ORDER BY category,name'),
      orders: all(
        "SELECT *,total-paid AS balance FROM summaries WHERE status='open' ORDER BY opened DESC,id DESC",
      ),
      staff: u.role === 'admin' ? all('SELECT id, name,login,role FROM users ORDER BY id') : [],
    };
  }
  function report(u, period) {
    admin(u);
    check(typeof period === 'string' && /^\d{4}-\d{2}(-\d{2})?$/.test(period), 'Escolha um dia ou mês.');
    const prefix = period + '%';
    return {
      period,
      days: all(
        `SELECT d.*,u.name AS operator,coalesce(sum(p.amount),0) AS total,
      coalesce(sum(CASE WHEN p.method='Dinheiro' THEN p.amount ELSE 0 END),0) AS cash,
      coalesce(sum(CASE WHEN p.method='Pix' THEN p.amount ELSE 0 END),0) AS pix,
      coalesce(sum(CASE WHEN p.method='Cartão' THEN p.amount ELSE 0 END),0) AS card
      FROM days d LEFT JOIN users u ON d.by_user=u.id LEFT JOIN payments p ON p.day=d.day WHERE d.day LIKE ? GROUP BY d.day ORDER BY d.day DESC`,
        prefix,
      ),
      orders: all(
        "SELECT * FROM summaries WHERE status='closed' AND finish_day LIKE ? ORDER BY finished DESC",
        prefix,
      ),
      payments: all(
        'SELECT p.*,o.customer,u.name AS operator FROM payments p JOIN orders o ON o.id=p.order_id JOIN users u ON u.id=p.user_id WHERE p.day LIKE ? ORDER BY p.at DESC,p.id DESC',
        prefix,
      ),
    };
  }
  function change(action, d, u, day, now) {
    if (action === 'staff') {
      admin(u);
      return addUser(d, 'staff');
    }
    if (action === 'product') {
      admin(u);
      const values = [field(d.name, 'produto'), field(d.category, 'categoria', 50), integer(d.price)];
      if (d.id)
        check(
          run(
            'UPDATE products SET name=?,category=?,price=? WHERE id=? AND active=1',
            ...values,
            integer(d.id),
          ).changes,
          'Produto indisponível.',
          409,
        );
      else run('INSERT INTO products(name,category,price) VALUES(?,?,?)', ...values);
      return {};
    }
    if (action === 'removeProduct') {
      admin(u);
      check(
        run('UPDATE products SET active=0 WHERE id=? AND active=1', integer(d.id)).changes,
        'Produto indisponível.',
        409,
      );
      return {};
    }
    if (action === 'closeDay') {
      admin(u);
      check(d.day === day && day === naturalDay(now), 'O movimento já foi encerrado.', 409);
      const last = get('SELECT coalesce(max(id),0) AS id FROM payments WHERE day=?', day).id;
      check(
        d.last === last,
        'O caixa recebeu outro lançamento. Confira os valores antes de encerrar.',
        409,
      );
      run("UPDATE days SET closed=?,mode='manual',by_user=? WHERE day=?", now, u.id, day);
      run('INSERT INTO days(day) VALUES(?)', dayKey(new Date(cutoff(day))));
      return {};
    }
    function addItem(id, v) {
      const p = get('SELECT * FROM products WHERE id=? AND active=1', integer(v.product));
      check(p && p.price === v.price, 'O cardápio mudou. Confira o preço antes de adicionar.', 409);
      run(
        'INSERT INTO lines(order_id,product,name,price,qty) VALUES(?,?,?,?,?) ON CONFLICT(order_id,product,name,price) DO UPDATE SET qty=qty+excluded.qty',
        id,
        p.id,
        p.name,
        p.price,
        integer(v.qty, 1, 999),
      );
    }
    if (action === 'open') {
      check(
        Array.isArray(d.items) && d.items.length > 0 && d.items.length <= 200,
        'Adicione pelo menos um produto ao pedido.',
      );
      const id = run(
        'INSERT INTO orders(customer,creator,opened) VALUES(?,?,?)',
        field(d.customer, 'nome do cliente'),
        u.id,
        now,
      ).lastInsertRowid;
      for (const item of d.items) addItem(id, item);
      return { id };
    }
    const o = summary(d.id);
    const log = (description, reason) =>
      run(
        'INSERT INTO changes(order_id,user_id,at,description,reason) VALUES(?,?,?,?,?)',
        o.id,
        u.id,
        now,
        description,
        reason,
      );
    if (action === 'refund') {
      admin(u);
      const p = get(
        'SELECT * FROM payments WHERE id=? AND order_id=? AND amount>0',
        integer(d.payment),
        o.id,
      );
      check(p, 'Recebimento inválido.');
      const left =
        get('SELECT coalesce(sum(amount),0) AS n FROM payments WHERE reversal_of=?', p.id).n + p.amount;
      const amount = integer(d.amount, 1, left);
      const reason = field(d.reason, 'motivo', 250);
      run(
        'INSERT INTO payments(order_id,user_id,day,at,method,amount,reversal_of,reason) VALUES(?,?,?,?,?,?,?,?)',
        o.id,
        u.id,
        day,
        now,
        p.method,
        -amount,
        p.id,
        reason,
      );
    } else {
      check(o.status === 'open', 'Este pedido já foi encerrado.', 409);
      if (action === 'add') {
        check(
          Array.isArray(d.items) && d.items.length > 0 && d.items.length <= 200,
          'Selecione os produtos.',
        );
        for (const item of d.items) addItem(o.id, item);
      } else if (action === 'reduce') {
        check(d.version === o.version, 'O pedido mudou. Confira os itens novamente.', 409);
        const line = get('SELECT * FROM lines WHERE id=? AND order_id=?', integer(d.line), o.id);
        check(line && line.qty > 0, 'Item indisponível.', 409);
        const qty = integer(d.qty, 1, line.qty);
        const hadPayment = get('SELECT id FROM payments WHERE order_id=? LIMIT 1', o.id);
        let reason = null;
        if (hadPayment) {
          admin(u);
          reason = field(d.reason, 'motivo', 250);
        }
        check(
          o.total - qty * line.price >= o.paid,
          'Estorne primeiro o valor que ultrapassa o novo total.',
        );
        run('UPDATE lines SET qty=qty-? WHERE id=?', qty, line.id);
        log('Retirada de ' + qty + ' × ' + line.name, reason);
      } else if (action === 'pay') {
        check(d.balance === o.balance, 'O saldo mudou. Confira o valor restante antes de receber.', 409);
        check(['Dinheiro', 'Pix', 'Cartão'].includes(d.method), 'Escolha a forma de pagamento.');
        const amount = integer(d.amount, 1, o.balance);
        run(
          'INSERT INTO payments(order_id,user_id,day,at,method,amount) VALUES(?,?,?,?,?,?)',
          o.id,
          u.id,
          day,
          now,
          d.method,
          amount,
        );
      } else throw new Problem('Operação desconhecida.', 404);
    }
    const s = summary(o.id);
    const status = s.total === 0 ? 'cancelled' : s.balance === 0 ? 'closed' : 'open';
    run(
      'UPDATE orders SET version=version+1,status=?,finished=?,finish_day=? WHERE id=?',
      status,
      status === 'open' ? null : now,
      status === 'open' ? null : day,
      o.id,
    );
    return { id: o.id, status };
  }
  function mutate(u, key, action, data) {
    check(
      typeof key === 'string' && /^[a-zA-Z0-9-]{16,80}$/.test(key),
      'Identificador de operação inválido.',
    );
    return tx(() => {
      const signatureData = action === 'staff' ? { name: data.name, login: data.login } : data;
      const sign = digest(JSON.stringify([action, signatureData]));
      const prior = get('SELECT * FROM requests WHERE user_id=? AND key=?', u.id, key);
      if (prior) {
        check(prior.signature === sign, 'Operação já utilizada.', 409);
        return JSON.parse(prior.result);
      }
      const now = clock(),
        day = active(now);
      const result = change(action, data, u, day, now);
      run('INSERT INTO requests VALUES(?,?,?,?)', u.id, key, sign, JSON.stringify(result));
      return result;
    });
  }
  tick();
  return { db, tick, initialized, setup, login, issue, session, logout, state, detail, report, mutate };
}
