'use strict';
const app = document.querySelector('#app'),
  modal = document.querySelector('#modal'),
  toastBox = document.querySelector('#toast');
const glyphs = {
  receipt:
    'M5 3l2 1.5L9 3l3 1.5L15 3l2 1.5L19 3v18l-2-1.5L15 21l-3-1.5L9 21l-2-1.5L5 21z M9 9h6 M9 13h6',
  menu: 'M4 4h6a3 3 0 0 1 2 1 3 3 0 0 1 2-1h6v15h-6a3 3 0 0 0-2 1 3 3 0 0 0-2-1H4z M12 5v15',
  team: 'M15 20v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M17 14a4 4 0 0 1 4 4v2 M10 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6 M16 4a3 3 0 0 1 0 6',
  chart: 'M4 4v16h16 M8 16v-4 M13 16V8 M18 16v-6',
  plus: 'M12 5v14 M5 12h14',
  minus: 'M5 12h14',
  close: 'M6 6l12 12 M18 6L6 18',
  search: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13 M15.5 15.5L21 21',
  time: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18 M12 7v6l4 2',
  lock: 'M6 10h12v10H6z M8 10V7a4 4 0 0 1 8 0v3',
  user: 'M12 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8 M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2',
  network: 'M3 8a14 14 0 0 1 18 0 M6 12a9 9 0 0 1 12 0 M9.5 15.5a4 4 0 0 1 5 0 M12 19h.02',
  exit: 'M10 4H4v16h6 M9 12h12 M17 8l4 4-4 4',
  bag: 'M5 8h14l1 13H4z M9 9V6a3 3 0 0 1 6 0v3',
  wallet: 'M3 6h17v14H3z M3 6l13-3v3 M15 11h6v5h-6z',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6',
  check: 'M4 12l5 5L20 6',
  edit: 'M4 20l5-1 12-12-4-4L5 15z M14 6l4 4',
  down: 'M6 9l6 6 6-6',
  cash: 'M2 6h20v12H2z M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6',
  cal: 'M4 6h16v15H4z M8 3v6 M16 3v6 M4 11h16',
};
function icon(k) {
  return (
    '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    glyphs[k] +
    '"/></svg>'
  );
}
function esc(v) {
  return String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}
const money = (v) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v / 100);
const amount = (v) => (v / 100).toFixed(2).replace('.', ',');
const when = (n, full = false) =>
  new Intl.DateTimeFormat('pt-BR', {
    ...(full ? { day: '2-digit', month: '2-digit' } : {}),
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Maceio',
  }).format(n);
function dayLabel(s, year = false) {
  const [y, m, d] = s.split('-');
  return d + '/' + m + (year ? '/' + y : '');
}
function cents(v) {
  const s = String(v).trim().replace(',', '.');
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s))
    throw Error('Informe um valor em reais com até duas casas decimais.');
  const [whole, fraction = ''] = s.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}
const initials = (s) =>
  s
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
const normalize = (s) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
const btn = (label, action, style = 'btn', i = '') =>
  '<button type="button" class="' +
  style +
  '" data-do="' +
  action +
  '">' +
  (i ? icon(i) : '') +
  esc(label) +
  '</button>';
const brand = () =>
  '<span class="brand"><img src="/marca.svg" width="40" height="40" alt="">Comanda</span>';
const empty = (i, title, copy) =>
  '<div class="empty"><span class="empty-icon">' +
  icon(i) +
  '</span><h3>' +
  esc(title) +
  '</h3><p>' +
  esc(copy) +
  '</p></div>';
const sub = (label, i = 'check') =>
  '<button class="btn primary" type="submit">' + icon(i) + esc(label) + '</button>';
const textField = (label, name, extra = '') =>
  '<label>' + label + '<input name="' + name + '" required ' + extra + '></label>';
const formError = () => '<div class="error" role="alert" hidden></div>';
function toast(s) {
  clearTimeout(toast.timer);
  modal.querySelector('.dialog-notice')?.remove();
  toastBox.classList.remove('show');
  if (modal.open) {
    const status = document.createElement('div');
    status.className = 'dialog-notice';
    status.setAttribute('role', 'status');
    status.textContent = s;
    modal.querySelector('.dialog-head').after(status);
    toast.timer = setTimeout(() => status.remove(), 4000);
  } else {
    toastBox.textContent = s;
    toastBox.classList.add('show');
    toast.timer = setTimeout(() => toastBox.classList.remove('show'), 4000);
  }
}
let state = null,
  view = 'orders',
  detail = null,
  draft = null,
  report = null,
  period = '',
  periodMode = 'day',
  reportTab = 'orders',
  modalKind = '',
  filter = '',
  busy = false,
  refreshCounter = 0,
  reportSeq = 0,
  polling = false,
  online = true,
  previousFocus = null;
const keys = new Map();
async function api(path, data) {
  let r;
  try {
    r = await fetch('/api/' + path, {
      method: data ? 'POST' : 'GET',
      headers: data ? { 'Content-Type': 'application/json' } : {},
      body: data ? JSON.stringify(data) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw Error('Sem conexão com o servidor. Confira a rede e tente novamente.');
  }
  const result = await r.json();
  if (!r.ok) {
    if (r.status === 401 && state && path !== 'login') {
      reset();
      await boot();
    }
    const error = Error(result.error || 'Não foi possível concluir.');
    error.status = r.status;
    throw error;
  }
  return result;
}
function identifier() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}
async function action(name, data) {
  const sig = JSON.stringify([name, data]);
  if (!keys.has(sig)) keys.set(sig, identifier());
  try {
    const res = await api('action', { action: name, data, key: keys.get(sig) });
    keys.delete(sig);
    return res;
  } catch (e) {
    if (e.status && e.status < 500) keys.delete(sig);
    throw e;
  }
}
function reset() {
  ++refreshCounter;
  ++reportSeq;
  state = null;
  report = null;
  view = 'orders';
  filter = '';
  period = '';
  periodMode = 'day';
  reportTab = 'orders';
  keys.clear();
  dismiss();
}
function dismiss() {
  if (modal.open) modal.close();
  modalKind = '';
  detail = null;
  draft = null;
  modal.innerHTML = '';
  if (previousFocus?.isConnected) previousFocus.focus();
  previousFocus = null;
}
function dialog(kind, title, content, wide = false, subtitle = '') {
  if (!modal.open) previousFocus = document.activeElement;
  modalKind = kind;
  modal.className = wide ? 'wide' : '';
  modal.innerHTML =
    '<header class="dialog-head"><div><h2>' +
    esc(title) +
    '</h2>' +
    (subtitle ? '<p>' + esc(subtitle) + '</p>' : '') +
    '</div><button class="icon-btn" type="button" data-do="dismiss" aria-label="Fechar">' +
    icon('close') +
    '</button></header>' +
    content;
  if (!modal.open) modal.showModal();
}
modal.addEventListener('cancel', (e) => {
  e.preventDefault();
  if (!busy) dismiss();
});
function showError(e, root) {
  const node = root?.querySelector('.error');
  if (node && node.isConnected) {
    node.textContent = e.message;
    node.hidden = false;
    node.scrollIntoView({ block: 'nearest' });
  } else toast(e.message);
}
async function boot() {
  const s = await api('session');
  if (s.user) {
    await load();
    shell();
    return;
  }
  const first = s.setup;
  app.setAttribute('aria-busy', 'false');
  app.innerHTML =
    '<div class="auth-layout"><aside class="auth-photo"><div class="photo-brand">' +
    brand() +
    '</div><div class="photo-title"><span class="gold-rule"></span><h2>Frente de<br><em>loja.</em></h2></div></aside><section class="auth-panel"><div class="auth-top"><div class="mobile-brand">' +
    brand() +
    '</div><span class="local-pill">' +
    icon('network') +
    'Rede local</span></div><div class="auth-form"><div class="section-mark">' +
    icon(first ? 'user' : 'lock') +
    '</div><p class="eyebrow">' +
    (first ? 'Primeiro acesso' : 'Área da equipe') +
    '</p><h1>' +
    (first ? 'Configure o balcão' : 'Entrar no balcão') +
    '</h1><p class="lead">' +
    (first
      ? 'Crie sua conta administrativa para cadastrar o cardápio e começar o atendimento.'
      : 'Use sua conta da loja para acessar os pedidos e o caixa.') +
    '</p>' +
    (first && !s.local
      ? '<div class="notice">Para criar a conta administrativa, abra o site pelo endereço localhost no computador da loja.</div>'
      : '<form id="auth" data-form="' +
        (first ? 'setup' : 'login') +
        '">' +
        (first
          ? textField(
              'Seu nome',
              'name',
              'autocomplete="name" maxlength="80" placeholder="Nome e sobrenome"',
            )
          : '') +
        textField(
          'Usuário',
          'login',
          'autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="40" placeholder="' +
            (first ? 'Escolha seu usuário' : 'Seu usuário') +
            '"',
        ) +
        '<label>Senha<span class="pass"><input type="password" required name="password" maxlength="128" autocomplete="' +
        (first ? 'new-password' : 'current-password') +
        '" ' +
        (first
          ? 'minlength="8" placeholder="Pelo menos 8 caracteres"'
          : 'placeholder="Digite sua senha"') +
        '><button type="button" class="eye" data-do="password" aria-label="Mostrar senha">' +
        icon('eye') +
        '</button></span></label>' +
        formError() +
        sub(first ? 'Criar conta administrativa' : 'Entrar', first ? 'user' : 'lock') +
        '</form>') +
    '</div><footer class="auth-foot">' +
    icon('time') +
    'Horário de Maceió</footer></section></div>';
}
async function load() {
  const seq = ++refreshCounter,
    next = await api('state');
  if (seq === refreshCounter) {
    state = next;
    online = true;
  }
}
const tabs = [
  ['orders', 'Pedidos', 'receipt'],
  ['products', 'Cardápio', 'menu'],
  ['staff', 'Equipe', 'team'],
  ['reports', 'Relatórios', 'chart'],
];
function shell() {
  if (!state) return;
  app.setAttribute('aria-busy', 'false');
  const allowed = state.user.role === 'admin' ? tabs : tabs.slice(0, 1);
  app.innerHTML =
    '<div class="shell"><aside class="sidebar"><div class="sb-brand">' +
    brand() +
    '</div><nav aria-label="Principal">' +
    allowed
      .map(
        ([id, title, i]) =>
          '<button type="button" data-do="nav-' +
          id +
          '" class="nav-item ' +
          (id === view ? 'selected' : '') +
          '" ' +
          (id === view ? 'aria-current="page"' : '') +
          '>' +
          icon(i) +
          title +
          '</button>',
      )
      .join('') +
    '</nav><div class="sb-user"><span class="avatar">' +
    esc(initials(state.user.name)) +
    '</span><div><strong>' +
    esc(state.user.name) +
    '</strong><small>' +
    (state.user.role === 'admin' ? 'Administrador' : 'Funcionário') +
    '</small></div><button type="button" class="icon-btn" data-do="logout" aria-label="Sair da conta">' +
    icon('exit') +
    '</button></div></aside><section class="workspace"><header class="topbar"><div>Frente de loja <span class="slash">/</span> <strong>' +
    tabs.find((t) => t[0] === view)[1] +
    '</strong></div><span id="connection" class="status">' +
    icon('network') +
    (online ? 'Servidor local' : 'Sem conexão') +
    '</span></header><div class="content" id="content"></div></section></div>';
  page();
}
function header(eyebrow, title, actionButton = '') {
  return (
    '<header class="page-head"><div><p class="eyebrow">' +
    esc(eyebrow) +
    '</p><h1>' +
    esc(title) +
    '</h1></div>' +
    actionButton +
    '</header>'
  );
}
function searchBox(placeholder) {
  return (
    '<label class="search">' +
    icon('search') +
    '<input id="search" aria-label="' +
    esc(placeholder) +
    '" placeholder="' +
    esc(placeholder) +
    '" value="' +
    esc(filter) +
    '"></label>'
  );
}
function page() {
  const c = document.querySelector('#content');
  if (!c) return;
  if (view === 'orders') {
    c.innerHTML =
      header('Atendimento', 'Pedidos em aberto', btn('Novo pedido', 'new', 'btn primary', 'plus')) +
      '<section class="box"><div class="box-top">' +
      searchBox('Buscar cliente pelo nome') +
      '<span class="count" id="count"></span></div><div id="items"></div></section>';
  } else if (view === 'products') {
    c.innerHTML =
      header(
        'Administração',
        'Cardápio',
        btn('Adicionar produto', 'product-new', 'btn primary', 'plus'),
      ) +
      '<section class="menu-page"><div class="menu-navigation"><label class="menu-category">Lista de categorias' +
      '<select id="menu-category" aria-label="Ir para uma categoria">' +
      '<option value="">Lista de categorias</option></select></label>' +
      searchBox('Buscar produto ou categoria') +
      '<span class="count" id="count" role="status"></span></div><div id="items"></div></section>';
  } else if (view === 'staff') {
    c.innerHTML =
      header(
        'Administração',
        'Equipe',
        btn('Cadastrar funcionário', 'staff-new', 'btn primary', 'plus'),
      ) +
      '<section class="box"><div class="box-top"><h2>Contas da loja</h2></div><div id="items"></div></section>';
  } else {
    renderReport();
    return;
  }
  lists();
}
function match(s, q = filter) {
  return normalize(s).includes(normalize(q));
}
function lists() {
  const node = document.querySelector('#items');
  if (!node) return;
  const count = document.querySelector('#count');
  if (view === 'orders') {
    const orders = state.orders.filter((o) => match(o.customer));
    count.textContent = orders.length + ' ' + (orders.length === 1 ? 'pedido' : 'pedidos');
    node.innerHTML = orders.length
      ? '<div class="order-grid">' +
        orders
          .map(
            (o) =>
              '<button class="order-card" data-do="order-' +
              o.id +
              '"><div class="card-top"><span class="number">#' +
              o.id +
              '</span><span class="tag">' +
              (o.paid ? 'Parcialmente pago' : 'Em aberto') +
              '</span></div><h3>' +
              esc(o.customer) +
              '</h3><p>' +
              icon('time') +
              when(o.opened, true) +
              ' · ' +
              esc(o.creator_name) +
              '</p><div class="money-line"><span>Saldo a receber</span><strong>' +
              money(o.balance) +
              '</strong></div></button>',
          )
          .join('') +
        '</div>'
      : empty(
          'receipt',
          filter ? 'Nenhum pedido encontrado' : 'Nenhum pedido em aberto',
          filter ? 'Busque outro nome.' : 'Os pedidos da equipe aparecem aqui até o último pagamento.',
        );
  } else if (view === 'products') {
    const products = state.products.filter((p) => match(p.name + ' ' + p.category));
    const categories = [...new Set(products.map((p) => p.category))];
    const selector = document.querySelector('#menu-category');
    const previousCategory = selector.value;
    selector.innerHTML =
      '<option value="">Lista de categorias</option>' +
      categories
        .map((category) => '<option value="' + esc(category) + '">' + esc(category) + '</option>')
        .join('');
    if (categories.includes(previousCategory)) selector.value = previousCategory;
    count.textContent = products.length + ' ' + (products.length === 1 ? 'produto' : 'produtos');
    node.innerHTML = products.length
      ? categories
          .map(
            (category, index) =>
              '<section class="box menu-section" data-category="' +
              esc(category) +
              '" aria-labelledby="menu-heading-' +
              index +
              '"><header class="menu-section-head"><h2 id="menu-heading-' +
              index +
              '">' +
              esc(category) +
              '</h2></header>' +
              products
                .filter((p) => p.category === category)
                .map(
                  (p) =>
                    '<div class="row"><div class="row-icon">' +
                    icon('menu') +
                    '</div><div class="grow"><strong>' +
                    esc(p.name) +
                    '</strong><small>' +
                    esc(p.category) +
                    '</small></div><b>' +
                    money(p.price) +
                    '</b><button class="icon-btn" data-do="product-' +
                    p.id +
                    '" aria-label="Editar ' +
                    esc(p.name) +
                    '">' +
                    icon('edit') +
                    '</button></div>',
                )
                .join('') +
              '</section>',
          )
          .join('')
      : empty(
          'menu',
          filter ? 'Nenhum produto encontrado' : 'Seu cardápio está vazio',
          filter
            ? 'Tente outro nome ou categoria.'
            : 'Cadastre os produtos e preços para abrir o primeiro pedido.',
        );
  } else if (view === 'staff') {
    node.innerHTML = state.staff
      .map(
        (u) =>
          '<div class="row"><span class="avatar">' +
          esc(initials(u.name)) +
          '</span><div class="grow"><strong>' +
          esc(u.name) +
          '</strong><small>' +
          esc(u.login) +
          '</small></div><span class="tag">' +
          (u.role === 'admin' ? 'Administrador' : 'Funcionário') +
          '</span></div>',
      )
      .join('');
  }
}
async function openOrder(id, stillRelevant = () => true) {
  const o = await api('order?id=' + id);
  if (!stillRelevant()) return;
  detail = o;
  draft = null;
  const admin = state.user.role === 'admin',
    open = o.status === 'open',
    changeable = open && (admin || !o.payments.length);
  const entries = o.lines
    .map(
      (l) =>
        '<div class="line"><span class="qty">' +
        l.qty +
        '×</span><div class="grow"><strong>' +
        esc(l.name) +
        '</strong><small>' +
        money(l.price) +
        ' cada</small></div><b>' +
        money(l.qty * l.price) +
        '</b>' +
        (changeable
          ? '<button class="icon-btn" data-do="reduce-' +
            l.id +
            '" aria-label="Retirar ' +
            esc(l.name) +
            '">' +
            icon('minus') +
            '</button>'
          : '') +
        '</div>',
    )
    .join('');
  const payments = o.payments
    .map((p) => {
      const left =
        p.amount + o.payments.filter((v) => v.reversal_of === p.id).reduce((s, v) => s + v.amount, 0);
      return (
        '<div class="line"><div class="grow"><strong>' +
        esc(p.amount < 0 ? 'Estorno · ' + p.method : p.method) +
        '</strong><small>' +
        when(p.at, true) +
        ' · ' +
        esc(p.operator) +
        (p.reason ? ' · ' + esc(p.reason) : '') +
        '</small></div><b>' +
        money(p.amount) +
        '</b>' +
        (admin && left > 0 ? btn('Estornar', 'refund-' + p.id, 'text-btn') : '') +
        '</div>'
      );
    })
    .join('');
  dialog(
    'order',
    o.customer,
    '<div class="dialog-body"><div class="balance-panel"><div><small>' +
      (open ? 'Saldo a receber' : 'Saldo do pedido') +
      '</small><strong>' +
      money(o.balance) +
      '</strong></div><span class="tag">' +
      (open ? 'Em aberto' : o.status === 'cancelled' ? 'Cancelado' : 'Finalizado') +
      '</span></div><div class="section-head"><h3>Itens do pedido</h3>' +
      (open ? btn('Adicionar', 'add', 'text-btn', 'plus') : '') +
      '</div>' +
      entries +
      '<div class="sum-line"><span>Total do pedido</span><b>' +
      money(o.total) +
      '</b></div><h3 class="section-head">Pagamentos</h3>' +
      (payments || '<p class="muted">Nenhum pagamento registrado.</p>') +
      (o.changes.length
        ? '<details><summary>Histórico de alterações</summary>' +
          o.changes
            .map(
              (v) =>
                '<p>' +
                esc(v.description) +
                ' · ' +
                esc(v.operator) +
                (v.reason ? ' · ' + esc(v.reason) : '') +
                '</p>',
            )
            .join('') +
          '</details>'
        : '') +
      '</div>' +
      (open
        ? '<footer class="dialog-foot">' +
          btn('Registrar pagamento', 'pay', 'btn primary', 'wallet') +
          '</footer>'
        : ''),
    false,
    'Pedido #' + o.id + ' · ' + when(o.opened, true) + ' · Criado por ' + o.creator_name,
  );
}
function editor(add = false) {
  draft = {
    id: add ? detail.id : null,
    items: new Map(),
    query: '',
    customer: add ? detail.customer : '',
  };
  dialog(
    'editor',
    add ? 'Adicionar produtos' : 'Novo pedido',
    '<form data-form="editor"><div class="dialog-body">' +
      (!add
        ? textField(
            'Nome do cliente',
            'customer',
            'maxlength="80" placeholder="Nome ou apelido" autocomplete="off"',
          ) + '<div id="similar"></div>'
        : '') +
      '<div class="editor-columns"><section><div class="section-head"><h3>Cardápio</h3></div>' +
      '<div class="order-catalog-scroll"><div class="order-menu-navigation">' +
      '<select id="category" aria-label="Ir para uma categoria do pedido"><option value="">Lista de categorias</option></select>' +
      '<label class="search">' +
      icon('search') +
      '<input id="product-search" placeholder="Buscar produto ou categoria" aria-label="Buscar produto ou categoria no pedido"></label>' +
      '</div><div id="catalog"></div></div></section><section class="cart-summary"><h3>Itens selecionados</h3><div id="cart-lines"></div></section></div>' +
      formError() +
      '</div><footer class="dialog-foot"><div><small>Quantidade e valor</small><b id="cart-total"></b></div>' +
      sub(add ? 'Adicionar ao pedido' : 'Abrir pedido', 'check') +
      '</footer></form>',
    true,
    add ? detail.customer : '',
  );
  catalog();
}
function catalog() {
  const ps = state.products.filter((p) => match(p.name + ' ' + p.category, draft.query));
  const categories = [...new Set(ps.map((p) => p.category))];
  const selector = document.querySelector('#category');
  const previousCategory = selector.value;
  selector.innerHTML =
    '<option value="">Lista de categorias</option>' +
    categories
      .map((category) => '<option value="' + esc(category) + '">' + esc(category) + '</option>')
      .join('');
  if (categories.includes(previousCategory)) selector.value = previousCategory;
  const selected = [...draft.items.values()];
  document.querySelector('#cart-lines').innerHTML = selected.length
    ? selected
        .map((item) => {
          const name = state.products.find((p) => p.id === item.product)?.name || 'Produto removido';
          return (
            '<div class="cart-line"><span>' +
            item.qty +
            ' × ' +
            esc(name) +
            '</span><b>' +
            money(item.qty * item.price) +
            '</b></div>'
          );
        })
        .join('')
    : '<p class="hint">Selecione os produtos no cardápio.</p>';
  document.querySelector('#cart-total').textContent =
    selected.reduce((n, i) => n + i.qty, 0) +
    ' · ' +
    money(selected.reduce((n, i) => n + i.qty * i.price, 0));
  modal.querySelector('[type=submit]').disabled = !selected.length;
  document.querySelector('#catalog').innerHTML = ps.length
    ? categories
        .map(
          (category, index) =>
            '<section class="order-menu-section" data-category="' +
            esc(category) +
            '" aria-labelledby="order-menu-heading-' +
            index +
            '"><header class="menu-section-head"><h4 id="order-menu-heading-' +
            index +
            '">' +
            esc(category) +
            '</h4></header>' +
            ps
              .filter((p) => p.category === category)
              .map((p) => {
                const n = draft.items.get(p.id)?.qty || 0;
                return (
                  '<div class="line"><div class="grow"><strong>' +
                  esc(p.name) +
                  '</strong><small>' +
                  esc(p.category) +
                  ' · ' +
                  money(p.price) +
                  '</small></div><div class="step">' +
                  (n
                    ? '<button type="button" class="icon-btn" data-do="minus-' +
                      p.id +
                      '" aria-label="Diminuir ' +
                      esc(p.name) +
                      '">' +
                      icon('minus') +
                      '</button><b>' +
                      n +
                      '</b>'
                    : '') +
                  '<button type="button" class="icon-btn add" data-do="plus-' +
                  p.id +
                  '" aria-label="Adicionar ' +
                  esc(p.name) +
                  '">' +
                  icon('plus') +
                  '</button></div></div>'
                );
              })
              .join('') +
            '</section>',
        )
        .join('')
    : empty(
        'menu',
        state.products.length ? 'Nenhum produto encontrado' : 'Cardápio vazio',
        state.products.length
          ? 'Tente outra busca.'
          : 'A administração precisa cadastrar um produto para abrir pedidos.',
      ) +
      (!state.products.length && state.user.role === 'admin'
        ? btn('Cadastrar produto', 'product-new', 'btn secondary', 'plus')
        : '');
}
function payment() {
  dialog(
    'pay',
    'Registrar pagamento',
    '<form data-form="pay"><div class="dialog-body"><div class="balance-panel"><div><small>Saldo de ' +
      esc(detail.customer) +
      '</small><strong>' +
      money(detail.balance) +
      '</strong></div>' +
      icon('wallet') +
      '</div><label>Forma de pagamento<select name="method"><option>Dinheiro</option><option>Pix</option><option>Cartão</option></select></label>' +
      textField(
        'Valor recebido (R$)',
        'amount',
        'inputmode="decimal" value="' + amount(detail.balance) + '"',
      ) +
      '<p class="hint">Para dividir a conta, informe apenas o valor recebido agora.</p>' +
      formError() +
      '</div><footer class="dialog-foot">' +
      btn('Voltar', 'back', 'btn secondary') +
      sub('Confirmar recebimento') +
      '</footer></form>',
  );
}
function reduction(id) {
  const l = detail.lines.find((v) => v.id === id);
  dialog(
    'reduce',
    'Retirar item',
    '<form data-form="reduce" data-id="' +
      id +
      '"><div class="dialog-body"><p>' +
      esc(l.name) +
      ' · ' +
      money(l.price) +
      ' cada</p>' +
      textField('Quantidade a retirar', 'qty', 'type="number" min="1" max="' + l.qty + '" value="1"') +
      (detail.payments.length ? textField('Motivo da redução', 'reason', 'maxlength="250"') : '') +
      '<p class="hint">Se o último item for retirado, o pedido será cancelado.</p>' +
      formError() +
      '</div><footer class="dialog-foot">' +
      btn('Voltar', 'back', 'btn secondary') +
      sub('Confirmar retirada') +
      '</footer></form>',
  );
}
function refund(id) {
  const p = detail.payments.find((v) => v.id === id);
  const left =
    p.amount + detail.payments.filter((v) => v.reversal_of === id).reduce((n, v) => n + v.amount, 0);
  dialog(
    'refund',
    'Estornar pagamento',
    '<form data-form="refund" data-id="' +
      id +
      '"><div class="dialog-body"><p>' +
      esc(p.method) +
      ' · Recebido por ' +
      esc(p.operator) +
      '</p>' +
      textField('Valor do estorno (R$)', 'amount', 'inputmode="decimal" value="' + amount(left) + '"') +
      textField('Motivo do estorno', 'reason', 'maxlength="250"') +
      formError() +
      '</div><footer class="dialog-foot">' +
      btn('Voltar', 'back', 'btn secondary') +
      sub('Registrar estorno') +
      '</footer></form>',
  );
}
function product(id) {
  const p = state.products.find((v) => v.id === id);
  dialog(
    'product',
    p ? 'Editar produto' : 'Adicionar produto',
    '<form data-form="product" data-id="' +
      (p?.id || '') +
      '"><div class="dialog-body">' +
      textField('Nome do produto', 'name', 'maxlength="80" value="' + esc(p?.name) + '"') +
      textField(
        'Categoria',
        'category',
        'list="categories" maxlength="50" value="' + esc(p?.category) + '"',
      ) +
      '<datalist id="categories">' +
      [...new Set(state.products.map((p) => p.category))]
        .map((c) => '<option value="' + esc(c) + '">')
        .join('') +
      '</datalist>' +
      textField(
        'Preço (R$)',
        'price',
        'inputmode="decimal" placeholder="0,00" value="' + (p ? amount(p.price) : '') + '"',
      ) +
      formError() +
      '</div><footer class="dialog-foot">' +
      (p ? btn('Remover produto', 'remove-' + id, 'text-btn danger') : '') +
      sub('Salvar produto') +
      '</footer></form>',
  );
}
function staff() {
  dialog(
    'staff',
    'Cadastrar funcionário',
    '<form data-form="staff"><div class="dialog-body">' +
      textField('Nome', 'name', 'maxlength="80"') +
      textField(
        'Usuário',
        'login',
        'maxlength="40" autocapitalize="none" spellcheck="false" autocomplete="off"',
      ) +
      textField(
        'Senha',
        'password',
        'type="password" minlength="8" maxlength="128" autocomplete="new-password" placeholder="Pelo menos 8 caracteres"',
      ) +
      formError() +
      '</div><footer class="dialog-foot">' +
      sub('Cadastrar funcionário') +
      '</footer></form>',
  );
}
function confirmForm(kind, title, content, label, id = '') {
  dialog(
    kind,
    title,
    '<form data-form="' +
      kind +
      '" data-id="' +
      esc(id) +
      '"><div class="dialog-body">' +
      content +
      formError() +
      '</div><footer class="dialog-foot">' +
      btn('Voltar', 'dismiss', 'btn secondary') +
      sub(label) +
      '</footer></form>',
  );
}
async function loadReport() {
  if (!period) period = state.day;
  const seq = ++reportSeq,
    p = period;
  const data = await api('report?period=' + encodeURIComponent(p));
  if (
    seq === reportSeq &&
    view === 'reports' &&
    p === period &&
    JSON.stringify(report) !== JSON.stringify(data)
  ) {
    report = data;
    renderReport();
  }
}
function renderReport() {
  const c = document.querySelector('#content');
  if (!c) return;
  const r = report?.period === period ? report : null;
  const totals = (r?.days || []).reduce(
    (s, d) => ({
      total: s.total + d.total,
      cash: s.cash + d.cash,
      pix: s.pix + d.pix,
      card: s.card + d.card,
    }),
    { total: 0, cash: 0, pix: 0, card: 0 },
  );
  const metrics = [
    ['total', 'Total recebido'],
    ['cash', 'Dinheiro'],
    ['pix', 'Pix'],
    ['card', 'Cartão'],
  ];
  const dayRec = r?.days.find((d) => d.day === period);
  c.innerHTML =
    header(
      'Administração',
      'Relatórios',
      state.canClose ? btn('Finalizar dia', 'close-day', 'btn secondary', 'lock') : '',
    ) +
    '<div class="report-controls"><div class="segment">' +
    ['day', 'month']
      .map(
        (mode, i) =>
          '<button class="' +
          (periodMode === mode ? 'on' : '') +
          '" data-do="period-' +
          mode +
          '">' +
          ['Por dia', 'Por mês'][i] +
          '</button>',
      )
      .join('') +
    '</div><label class="period-field">' +
    (periodMode === 'day' ? 'Dia de movimento' : 'Mês de movimento') +
    '<input id="period" type="' +
    (periodMode === 'day' ? 'date' : 'month') +
    '" value="' +
    esc(period) +
    '"></label></div>' +
    (!r
      ? '<p class="muted">Carregando o período…</p>'
      : '<div class="metrics">' +
        metrics
          .map(
            ([key, label]) =>
              '<div class="metric"><small>' +
              label +
              '</small><strong>' +
              money(totals[key]) +
              '</strong></div>',
          )
          .join('') +
        '</div>' +
        (dayRec
          ? '<p class="movement">' +
            icon('time') +
            (dayRec.closed
              ? 'Movimento encerrado ' +
                (dayRec.mode === 'manual' ? 'por ' + esc(dayRec.operator) : 'automaticamente') +
                ' em ' +
                when(dayRec.closed, true)
              : 'Movimento aberto · fechamento automático à 1h') +
            '</p>'
          : '') +
        (periodMode === 'month'
          ? '<section class="box report-days"><div class="box-top"><h2>Movimento por dia</h2></div>' +
            (r.days
              .map(
                (d) =>
                  '<button class="report-row" data-do="day-' +
                  d.day +
                  '"><strong>' +
                  dayLabel(d.day, true) +
                  '</strong><b>' +
                  money(d.total) +
                  '</b></button>',
              )
              .join('') || '<p class="padded muted">Nenhum movimento neste mês.</p>') +
            '</section>'
          : '') +
        '<section class="box"><div class="box-top"><div class="segment"><button data-do="tab-orders" class="' +
        (reportTab === 'orders' ? 'on' : '') +
        '">Pedidos finalizados</button><button data-do="tab-payments" class="' +
        (reportTab === 'payments' ? 'on' : '') +
        '">Recebimentos</button></div></div>' +
        (reportTab === 'orders'
          ? r.orders
              .map(
                (o) =>
                  '<button class="report-row" data-do="order-' +
                  o.id +
                  '"><div><strong>' +
                  esc(o.customer) +
                  '</strong><small>#' +
                  o.id +
                  ' · ' +
                  when(o.finished, true) +
                  ' · ' +
                  esc(o.creator_name) +
                  '</small></div><b>' +
                  money(o.total) +
                  '</b></button>',
              )
              .join('') ||
            empty(
              'receipt',
              'Nenhum pedido finalizado',
              'Os pedidos aparecem aqui quando o saldo chega a zero.',
            )
          : r.payments
              .map(
                (p) =>
                  '<button class="report-row" data-do="order-' +
                  p.order_id +
                  '"><div><strong>' +
                  esc(p.customer) +
                  ' · ' +
                  esc(p.method) +
                  '</strong><small>' +
                  when(p.at, true) +
                  ' · ' +
                  esc(p.operator) +
                  (p.reason ? ' · Estorno: ' + esc(p.reason) : '') +
                  '</small></div><b>' +
                  money(p.amount) +
                  '</b></button>',
              )
              .join('') ||
            empty('wallet', 'Nenhum recebimento', 'Os pagamentos do período aparecerão aqui.')) +
        '</section>');
}
let closeData = null;
async function closing() {
  await load();
  const r = await api('report?period=' + state.day),
    d = r.days[0];
  closeData = { day: d.day, last: r.payments.reduce((highest, p) => Math.max(highest, p.id), 0) };
  confirmForm(
    'closeDay',
    'Finalizar dia de movimento',
    '<p>Confira os valores de <b>' +
      dayLabel(d.day, true) +
      '</b> antes de encerrar o caixa.</p><div class="close-values">' +
      [
        ['Dinheiro', d.cash],
        ['Pix', d.pix],
        ['Cartão', d.card],
        ['Total recebido', d.total],
      ]
        .map(([k, v]) => '<div><span>' + k + '</span><b>' + money(v) + '</b></div>')
        .join('') +
      '</div><p class="hint">Pedidos com saldo continuam em aberto. Novos pagamentos entram no movimento seguinte.</p>',
    'Confirmar fechamento',
  );
}
async function syncAfter() {
  await load();
  if (view === 'reports') await loadReport();
  else lists();
}
async function choose(a) {
  if (a === 'password') {
    const i = document.querySelector('[name=password]');
    const hidden = i.type === 'password';
    i.type = hidden ? 'text' : 'password';
    document
      .querySelector('.eye')
      .setAttribute('aria-label', hidden ? 'Ocultar senha' : 'Mostrar senha');
    return;
  }
  if (a === 'dismiss') {
    dismiss();
    return;
  }
  if (a === 'logout') {
    await api('logout', {});
    reset();
    await boot();
    return;
  }
  if (a.startsWith('nav-')) {
    dismiss();
    view = a.slice(4);
    filter = '';
    if (view === 'reports' && !period) period = state.day;
    shell();
    if (view === 'reports') await loadReport();
    return;
  }
  if (a === 'new') {
    editor();
    return;
  }
  if (a === 'add') {
    editor(true);
    return;
  }
  if (a === 'pay') {
    payment();
    return;
  }
  if (a === 'back') {
    await openOrder(detail.id);
    return;
  }
  if (a === 'close-day') {
    await closing();
    return;
  }
  if (a === 'staff-new') {
    staff();
    return;
  }
  if (a.startsWith('tab-')) {
    reportTab = a.slice(4);
    renderReport();
    return;
  }
  if (a.startsWith('period-') || a.startsWith('day-')) {
    const day = a.startsWith('day-');
    periodMode = day ? 'day' : a.slice(7);
    period = day
      ? a.slice(4)
      : periodMode === 'month'
        ? period.slice(0, 7)
        : state.day.startsWith(period)
          ? state.day
          : period.length === 7
            ? period + '-01'
            : period;
    renderReport();
    await loadReport();
    return;
  }
  const [cmd, param] = a.split('-'),
    id = Number(param);
  if (cmd === 'order') return openOrder(id);
  if (cmd === 'product') return product(id);
  if (cmd === 'reduce') return reduction(id);
  if (cmd === 'refund') return refund(id);
  if (cmd === 'remove') {
    const p = state.products.find((p) => p.id === id);
    return confirmForm(
      'removeProduct',
      'Remover produto',
      '<p>Remover <b>' +
        esc(p.name) +
        '</b> do cardápio? Os pedidos já lançados preservam o produto e o preço.</p>',
      'Remover do cardápio',
      id,
    );
  }
  if (cmd === 'plus' || cmd === 'minus') {
    const p = state.products.find((p) => p.id === id),
      item = draft.items.get(id) || { product: id, price: p.price, qty: 0 };
    item.qty += cmd === 'plus' ? 1 : -1;
    if (item.qty > 999) {
      item.qty = 999;
      toast('Limite de 999 unidades por lançamento.');
    }
    if (item.qty > 0) draft.items.set(id, item);
    else draft.items.delete(id);
    catalog();
  }
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-do]');
  if (!b || busy) return;
  try {
    await choose(b.dataset.do);
  } catch (err) {
    showError(err, modal.open ? modal : app);
  }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'search') {
    filter = e.target.value;
    lists();
  }
  if (e.target.id === 'product-search') {
    draft.query = e.target.value;
    catalog();
  }
  if (e.target.name === 'customer' && modalKind === 'editor') {
    draft.customer = e.target.value;
    const similar = state.orders.filter(
      (o) => draft.customer.trim() && match(o.customer, draft.customer),
    );
    document.querySelector('#similar').innerHTML = similar.length
      ? '<div class="similar"><b>Pedidos já abertos</b>' +
        similar
          .map(
            (o) =>
              '<button type="button" class="report-row" data-do="order-' +
              o.id +
              '"><span>' +
              esc(o.customer) +
              ' · #' +
              o.id +
              ' · ' +
              when(o.opened) +
              '</span><b>' +
              money(o.balance) +
              '</b></button>',
          )
          .join('') +
        '<small>Continue o cadastro para abrir um pedido separado.</small></div>'
      : '';
  }
});
document.addEventListener('change', async (e) => {
  if (e.target.id === 'menu-category' && e.target.value) {
    const section = [...document.querySelectorAll('.menu-section')].find(
      (item) => item.dataset.category === e.target.value,
    );
    if (section) {
      section.scrollIntoView({
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
        block: 'start',
      });
    }
  }
  if (e.target.id === 'category') {
    const scroller = modal.querySelector('.order-catalog-scroll');
    const section = [...modal.querySelectorAll('.order-menu-section')].find(
      (item) => item.dataset.category === e.target.value,
    );
    const navigation = modal.querySelector('.order-menu-navigation');
    const top = section
      ? scroller.scrollTop +
        section.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top -
        navigation.offsetHeight -
        8
      : 0;
    scroller.scrollTo({
      top,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }
  if (e.target.id === 'period' && e.target.value) {
    period = e.target.value;
    try {
      await loadReport();
    } catch (err) {
      toast(err.message);
    }
  }
});
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (busy) return;
  const f = e.target,
    kind = f.dataset.form,
    button = f.querySelector('[type=submit]'),
    d = Object.fromEntries(new FormData(f));
  const errBox = f.querySelector('.error');
  if (errBox) errBox.hidden = true;
  busy = true;
  button.disabled = true;
  try {
    if (kind === 'setup' || kind === 'login') {
      await api(kind, d);
      await load();
      shell();
      return;
    }
    let result, idToShow;
    if (kind === 'editor') {
      const items = [...draft.items.values()],
        id = draft.id;
      result = id
        ? await action('add', { id, items })
        : await action('open', { customer: d.customer, items });
      idToShow = result.id;
    } else if (kind === 'pay') {
      result = await action('pay', {
        id: detail.id,
        amount: cents(d.amount),
        balance: detail.balance,
        method: d.method,
      });
      if (result.status === 'open') idToShow = result.id;
    } else if (kind === 'reduce') {
      result = await action('reduce', {
        id: detail.id,
        version: detail.version,
        line: Number(f.dataset.id),
        qty: Number(d.qty),
        reason: d.reason,
      });
      if (result.status === 'open') idToShow = result.id;
    } else if (kind === 'refund') {
      result = await action('refund', {
        id: detail.id,
        payment: Number(f.dataset.id),
        amount: cents(d.amount),
        reason: d.reason,
      });
      idToShow = result.id;
    } else if (kind === 'product') {
      await action('product', {
        name: d.name,
        category: d.category,
        price: cents(d.price),
        id: Number(f.dataset.id) || null,
      });
    } else if (kind === 'removeProduct') {
      await action(kind, { id: Number(f.dataset.id) });
    } else if (kind === 'staff') {
      await action(kind, d);
    } else if (kind === 'closeDay') {
      await action(kind, closeData);
    }
    dismiss();
    await syncAfter();
    if (idToShow) await openOrder(idToShow);
    const messages = {
      editor: 'Pedido atualizado.',
      pay:
        result?.status === 'closed'
          ? 'Pagamento registrado. Pedido finalizado.'
          : 'Pagamento registrado.',
      refund: 'Estorno registrado.',
      reduce: 'Item retirado.',
      staff: 'Funcionário cadastrado.',
      product: 'Produto salvo.',
      removeProduct: 'Produto removido.',
      closeDay: 'Dia de movimento encerrado.',
    };
    toast(messages[kind] || 'Concluído.');
  } catch (err) {
    if (err.status === 409 && (kind === 'pay' || kind === 'reduce')) {
      const orderId = detail?.id;
      dismiss();
      try {
        await syncAfter();
        if (state.orders.some((o) => o.id === orderId)) await openOrder(orderId);
      } catch {}
      toast(err.message);
    } else if (err.status === 409 && kind === 'editor' && draft) {
      try {
        await load();
        for (const [id, item] of draft.items) {
          const current = state.products.find((p) => p.id === id);
          if (!current || current.price !== item.price) draft.items.delete(id);
        }
        catalog();
      } catch {}
      showError(err, f);
    } else if (err.status === 409 && kind === 'closeDay') {
      dismiss();
      try {
        await syncAfter();
        if (state.canClose) await closing();
      } catch {}
      toast(err.message);
    } else showError(err, f);
  } finally {
    busy = false;
    if (button.isConnected) button.disabled = kind === 'editor' && !draft?.items.size;
  }
});
async function poll() {
  if (!state || busy || polling || document.hidden) return;
  polling = true;
  try {
    const previous = state;
    await load();
    if (!state) return;
    if (view === 'reports' && !modal.open && document.activeElement?.id !== 'period') await loadReport();
    else if (JSON.stringify(previous) !== JSON.stringify(state)) lists();
    if (modalKind === 'order' && detail && !busy) {
      const current = state.orders.find((o) => o.id === detail.id);
      if (detail.status === 'open' && (!current || current.version !== detail.version)) {
        const id = detail.id;
        if (current || state.user.role === 'admin')
          await openOrder(id, () => modalKind === 'order' && detail?.id === id && !busy);
        else {
          dismiss();
          toast('Pedido finalizado em outro aparelho.');
        }
      }
    }
    const badge = document.querySelector('#connection');
    if (badge) badge.innerHTML = icon('network') + 'Servidor local';
  } catch {
    online = false;
    const badge = document.querySelector('#connection');
    if (badge) badge.textContent = 'Sem conexão';
  } finally {
    polling = false;
  }
}
setInterval(poll, 5000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) poll();
});
boot().catch((e) => {
  app.innerHTML =
    '<section class="startup-error"><h1>Servidor indisponível</h1><p>' +
    esc(e.message) +
    '</p><button class="btn primary" id="retry">Tentar novamente</button></section>';
  document.querySelector('#retry').onclick = () => location.reload();
});
