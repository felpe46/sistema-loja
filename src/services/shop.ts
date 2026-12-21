import { request, mutate } from './http';
import type {
  DispatchPreview,
  DispatchResult,
  Session,
  User,
  ShopState,
  Order,
  OrderSummary,
  Product,
  MutationResult,
  Report,
  PrintJob,
} from '../domain/models';
export interface LoginResult { user?: User; requires_mfa?: boolean; challenge?: string; mfa_method?: 'email' | 'totp'; }
export interface DeliveryLocations {
  neighborhoods: { id: number; name: string; delivery_fee: number }[];
  streets: { id: number; neighborhood_id: number; name: string }[];
}
export interface DeliveryCustomer {
  phone: string;
  name: string;
  neighborhood_id: number | null;
  neighborhood: string;
  address: string;
  number: string;
  complement: string;
}
export const authService = {
  session: () => request<Session>('/session'),
  login: (login: string, password: string) =>
    request<LoginResult>('/login', { method: 'POST', body: JSON.stringify({ login, password }) }),
  setup: (name: string, login: string, password: string, email?: string) =>
    request<{ user: User }>('/setup', {
      method: 'POST',
      body: JSON.stringify({ name, login, password, ...(email ? { email } : {}) }),
    }),
  completeMfa: (challenge: string, code: string) => request<{ user: User }>('/login/mfa', { method: 'POST', body: JSON.stringify({ challenge, code }) }),
  recover: (data: unknown) => request<{ sent: boolean; email: string; message: string; expires: number }>('/recovery', { method: 'POST', body: JSON.stringify(data) }),
  validateReset: (token: string, signal?: AbortSignal) => request<{ expires: number }>('/recovery/validate', { method: 'POST', body: JSON.stringify({ token }), signal }),
  resetPassword: (token: string, newPassword: string, confirmPassword: string) => request<{ message: string }>('/recovery/reset', { method: 'POST', body: JSON.stringify({ token, newPassword, confirmPassword }) }),
  activity: () => request('/security/activity', { method: 'POST', body: '{}' }),
  logout: () => request('/logout', { method: 'POST', body: '{}' }),
};
interface OrderBoard {
  revision: string;
  day: string;
  orders: Pick<OrderSummary, 'id' | 'order_number' | 'customer' | 'order_type' | 'opened' | 'creator_name' |
    'version' | 'delivery_phone' | 'delivery_address' | 'delivery_number' | 'delivery_complement' |
    'delivery_neighborhood' | 'total' | 'paid' | 'balance'>[];
  dispatched: (Pick<OrderSummary, 'id' | 'order_number' | 'customer' | 'delivery_address' |
    'delivery_number' | 'delivery_neighborhood' | 'total'> & { dispatched_at: number })[];
}

// A revisão pertence a esta tela e é descartada ao sair dela.
export function createOrderBoardLoader() {
  let board: OrderBoard | undefined;
  return async (signal: AbortSignal) => {
    const query = board ? '?since=' + encodeURIComponent(board.revision) : '';
    // Uma conexão travada não deve impedir os próximos ciclos de atualização.
    const requestSignal = typeof AbortSignal.any === 'function'
      ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : signal;
    const result = await request<OrderBoard | { unchanged: true }>('/orders/board' + query, { signal: requestSignal });
    if (signal.aborted) throw new DOMException('Consulta cancelada', 'AbortError');
    if ('unchanged' in result) {
      if (!board) throw new Error('Recarregue os pedidos.');
      return board;
    }
    board = result;
    return board;
  };
}

export const shopService = {
  deliverySettings: (signal?: AbortSignal) => request<{ dispatch_message: string }>('/delivery-settings', { signal }),
  saveDispatchMessage: (dispatch_message: string) => mutate<{ dispatch_message: string }>('PATCH', '/delivery-settings', { dispatch_message }),
  dispatchPreview: (id: number, signal?: AbortSignal) => request<DispatchPreview>('/orders/' + id + '/dispatch', { signal }),
  dispatch: (id: number, version: number) => mutate<DispatchResult>('POST', '/orders/' + id + '/dispatch', { version }),
  deliveryLocations: (signal?: AbortSignal) => request<DeliveryLocations>('/delivery-locations', { signal }),
  deliveryCustomer: (phone: string) =>
    request<{ customer: DeliveryCustomer | null }>('/delivery-customer?phone=' + encodeURIComponent(phone)),
  saveNeighborhood: (id: number | null, name: string, delivery_fee: number) =>
    mutate<MutationResult>(id ? 'PATCH' : 'POST', '/delivery-neighborhoods' + (id ? '/' + id : ''), { name, delivery_fee }),
  removeNeighborhood: (id: number) => mutate('DELETE', '/delivery-neighborhoods/' + id, {}),
  saveStreet: (id: number | null, neighborhood_id: number, name: string) =>
    mutate<MutationResult>(id ? 'PATCH' : 'POST', '/delivery-streets' + (id ? '/' + id : ''), { neighborhood_id, name }),
  removeStreet: (id: number) => mutate('DELETE', '/delivery-streets/' + id, {}),
  state: (signal?: AbortSignal) => request<ShopState>('/state', { signal }),
  products: (signal?: AbortSignal) => request<Product[]>('/products', { signal }),
  order: (id: number, signal?: AbortSignal) => request<Order>('/orders/' + id, { signal }),
  orderHistory: (query: string, page: number, signal?: AbortSignal) =>
    request<{
      items: Pick<OrderSummary, 'id' | 'order_number' | 'customer' | 'creator_name' | 'dispatched_at' | 'finish_day' | 'total' | 'order_type'>[];
      total: number;
      page: number;
      pageSize: number;
    }>(
      '/orders/history?' + new URLSearchParams({ q: query, page: String(page), pageSize: '50' }), { signal }),
  printJobs: (id: number, signal: AbortSignal) =>
    request<{ configured: boolean; jobs: PrintJob[] }>('/orders/' + id + '/print-jobs', { signal }),
  printPending: (signal: AbortSignal) => request<{
    configured: boolean;
    orders: { id: number; customer: string; order_number: number; pending: number }[];
  }>('/orders/print-pending', { signal }),
  reprint: (id: number, job: number) =>
    mutate('POST', '/orders/' + id + '/print-jobs/' + job + '/reprint', {}),
  createOrder: (data: unknown, key?: string) =>
    mutate<{ id: number; order_number?: number; print_job?: number }>('POST', '/orders', data, key),
  updateOrder: (id: number, data: unknown) => mutate<MutationResult>('PATCH', '/orders/' + id, data),
  updateDeliveryChange: (id: number, data: unknown) => mutate<MutationResult>('PATCH', '/orders/' + id + '/change', data),
  deleteOrder: (id: number, data: unknown) => mutate<MutationResult>('DELETE', '/orders/' + id, data),
  addItems: (id: number, data: unknown, key?: string) =>
    mutate<MutationResult>('POST', '/orders/' + id + '/items', data, key),
  editItem: (id: number, line: number, data: unknown) =>
    mutate<MutationResult>('PATCH', '/orders/' + id + '/items/' + line, data),
  removeItem: (id: number, line: number, data: unknown) =>
    mutate<MutationResult>('DELETE', '/orders/' + id + '/items/' + line, data),
  pay: (id: number, data: unknown) =>
    mutate<MutationResult>('POST', '/orders/' + id + '/payments', data),
  refund: (id: number, payment: number, data: unknown) =>
    mutate<MutationResult>('POST', '/orders/' + id + '/payments/' + payment + '/refund', data),
  product: (id: number) => request<Product>('/products/' + id),
  saveProduct: (id: number | null, data: unknown) =>
    mutate<MutationResult>(id ? 'PATCH' : 'POST', id ? '/products/' + id : '/products', data),
  deleteProduct: (id: number) => mutate<MutationResult>('DELETE', '/products/' + id, {}),
  staff: () => request<User[]>('/staff'),
  removedStaff: (signal?: AbortSignal) => request<User[]>('/staff?status=inactive', { signal }),
  addStaff: (data: unknown) => mutate<User & { reactivated?: boolean }>('POST', '/staff', data),
  removeStaff: (id: number) => mutate<Record<string, never>>('DELETE', '/staff/' + id, {}),
  report: (period: string | { from: string; to: string }, signal?: AbortSignal) =>
    request<Report>('/reports?' + new URLSearchParams(
      typeof period === 'string' ? { period } : period,
    ), { signal }),
  closeDay: (data: unknown) => mutate<MutationResult>('POST', '/days/close', data),
};
