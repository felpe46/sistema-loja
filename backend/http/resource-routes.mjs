import { admin, check } from '../domain/validation.mjs';
export function reportQuery(url) {
  const params = url.searchParams,
    range = params.has('from') || params.has('to');
  check(!(range && params.has('period')), 'Escolha período ou intervalo, sem combinar os filtros.');
  return range ? { from: params.get('from'), to: params.get('to') } : params.get('period');
}
export async function resourceRoutes({ req, url, user, store, body, json }) {
  const parts = url.pathname.split('/').filter(Boolean).slice(1);
  const [resource, idValue, child, childId, operation] = parts;
  const id = Number(idValue),
    childNumber = Number(childId),
    method = req.method;
  if (method === 'GET') {
    if (resource === 'products' && parts.length === 1) {
      json(200, store.state(user).products);
      return true;
    }
    if (resource === 'products' && parts.length === 2) {
      admin(user);
      const product = store.state(user).products.find((product) => product.id === id);
      check(product, 'Produto não encontrado.', 404);
      json(200, product);
      return true;
    }
    if (resource === 'orders' && parts.length === 1) {
      const status = url.searchParams.get('status');
      check(status === null || status === 'open' || status === 'closed', 'Status de pedido inválido.');
      json(200, status === 'closed' ? store.completed() : store.state(user).orders);
      return true;
    }
    if (resource === 'orders' && parts.length === 2) {
      json(200, store.detail(id, user));
      return true;
    }
    if (resource === 'staff' && parts.length === 1) {
      admin(user);
      json(200, store.state(user).staff);
      return true;
    }
    if (resource === 'reports') {
      json(200, store.report(user, reportQuery(url)));
      return true;
    }
    return false;
  }
  let action;
  if (resource === 'products' && parts.length === 1 && method === 'POST') action = 'product';
  if (resource === 'products' && parts.length === 2 && method === 'PATCH') action = 'product';
  if (resource === 'products' && parts.length === 2 && method === 'DELETE') action = 'removeProduct';
  if (resource === 'orders' && parts.length === 1 && method === 'POST') action = 'open';
  if (resource === 'orders' && parts.length === 2 && method === 'PATCH') action = 'editOrder';
  if (resource === 'orders' && parts.length === 2 && method === 'DELETE') action = 'deleteOrder';
  if (resource === 'orders' && parts.length === 3 && child === 'items' && method === 'POST')
    action = 'add';
  if (resource === 'orders' && parts.length === 4 && child === 'items' && method === 'PATCH')
    action = 'editLine';
  if (resource === 'orders' && parts.length === 4 && child === 'items' && method === 'DELETE')
    action = 'reduce';
  if (resource === 'orders' && parts.length === 3 && child === 'payments' && method === 'POST')
    action = 'pay';
  if (
    resource === 'orders' &&
    parts.length === 5 &&
    child === 'payments' &&
    operation === 'refund' &&
    method === 'POST'
  )
    action = 'refund';
  if (resource === 'staff' && parts.length === 1 && method === 'POST') action = 'staff';
  if (resource === 'staff' && parts.length === 2 && method === 'DELETE') action = 'removeStaff';
  if (resource === 'days' && idValue === 'close' && method === 'POST') action = 'closeDay';
  if (!action) return false;
  const data = await body(req);
  if (Number.isInteger(id) && id > 0) data.id = id;
  if (action === 'removeStaff') data.id = id;
  if (child === 'items' && childId) data.line = childNumber;
  if (child === 'payments' && childId) data.payment = childNumber;
  json(200, store.mutate(user, req.headers['idempotency-key'], action, data));
  return true;
}
