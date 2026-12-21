import { admin, check } from '../domain/validation.mjs';
export function reportQuery(url) {
  const params = url.searchParams,
    range = params.has('from') || params.has('to');
  check(!(range && params.has('period')), 'Escolha período ou intervalo, sem combinar os filtros.');
  return range ? { from: params.get('from'), to: params.get('to') } : params.get('period');
}
export async function resourceRoutes({ req, url, user, store, body, json, context = {} }) {
  const parts = url.pathname.split('/').filter(Boolean).slice(1);
  const [resource, idValue, child, childId, operation] = parts;
  const id = Number(idValue),
    childNumber = Number(childId),
    method = req.method;
  if (method === 'GET') {
    if (resource === 'orders' && idValue === 'print-pending' && parts.length === 2) {
      json(200, store.printing.pending()); return true;
    }
    if (resource === 'orders' && idValue === 'history' && parts.length === 2) {
      const q = url.searchParams.get('q') ?? '';
      const pageText = url.searchParams.get('page') ?? '1';
      const sizeText = url.searchParams.get('pageSize') ?? '50';
      check(q.length <= 80 && /^\d{1,5}$/.test(pageText) && /^\d{1,3}$/.test(sizeText), 'Consulta inválida.');
      const page = Number(pageText), size = Number(sizeText);
      check(page >= 1 && page <= 10000 && size >= 1 && size <= 100, 'Página ou tamanho inválido.');
      json(200, store.history(q.trim(), page, size)); return true;
    }
    if (resource === 'orders' && idValue === 'board' && parts.length === 2) {
      json(200, store.orderBoard(url.searchParams.get('since')));
      return true;
    }
    if (resource === 'delivery-settings' && parts.length === 1) {
      json(200, store.deliverySettings(user)); return true;
    }
    if (resource === 'orders' && parts.length === 3 && child === 'dispatch') {
      json(200, store.dispatchPreview(id, user)); return true;
    }
    if (resource === 'orders' && parts.length === 3 && child === 'print-jobs') {
      json(200, store.printJobs(id, user)); return true;
    }
    if (resource === 'delivery-locations' && parts.length === 1) {
      json(200, store.deliveryLocations());
      return true;
    }
    if (resource === 'delivery-customer' && parts.length === 1) {
      json(200, { customer: store.deliveryCustomer(url.searchParams.get('phone')) });
      return true;
    }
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
      check(status === null || status === 'open' || status === 'closed' || status === 'dispatched', 'Status de pedido inválido.');
      json(200, status === 'closed' ? store.completed() : status === 'dispatched' ? store.dispatched() : store.state(user).orders);
      return true;
    }
    if (resource === 'orders' && parts.length === 2) {
      json(200, store.detail(id, user));
      return true;
    }
    if (resource === 'staff' && parts.length === 1) {
      json(200, store.staff(user, url.searchParams.get('status') ?? 'active'));
      return true;
    }
    if (resource === 'reports') {
      json(200, store.report(user, reportQuery(url)));
      return true;
    }
    return false;
  }
  let action;
  if (resource === 'delivery-settings' && parts.length === 1 && method === 'PATCH') action = 'saveDispatchMessage';
  if (resource === 'orders' && parts.length === 3 && child === 'dispatch' && method === 'POST') action = 'dispatch';
  if (resource === 'orders' && parts.length === 5 && child === 'print-jobs' && operation === 'reprint' && method === 'POST')
    action = 'reprint';
  if (resource === 'delivery-neighborhoods' && parts.length === 1 && method === 'POST') action = 'saveNeighborhood';
  if (resource === 'delivery-neighborhoods' && parts.length === 2 && method === 'PATCH') action = 'saveNeighborhood';
  if (resource === 'delivery-neighborhoods' && parts.length === 2 && method === 'DELETE') action = 'removeNeighborhood';
  if (resource === 'delivery-streets' && parts.length === 1 && method === 'POST') action = 'saveStreet';
  if (resource === 'delivery-streets' && parts.length === 2 && method === 'PATCH') action = 'saveStreet';
  if (resource === 'delivery-streets' && parts.length === 2 && method === 'DELETE') action = 'removeStreet';
  if (resource === 'products' && parts.length === 1 && method === 'POST') action = 'product';
  if (resource === 'products' && parts.length === 2 && method === 'PATCH') action = 'product';
  if (resource === 'products' && parts.length === 2 && method === 'DELETE') action = 'removeProduct';
  if (resource === 'orders' && parts.length === 1 && method === 'POST') action = 'open';
  if (resource === 'orders' && parts.length === 2 && method === 'PATCH') action = 'editOrder';
  if (resource === 'orders' && parts.length === 3 && child === 'change' && method === 'PATCH') action = 'setDeliveryChange';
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
  if (action === 'reprint') data.job = childNumber;
  json(200, await store.mutate(user, req.headers['idempotency-key'], action, data, context));
  return true;
}
