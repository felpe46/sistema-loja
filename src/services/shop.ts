import { request, mutate } from './http';
import type {
  Session,
  User,
  ShopState,
  Order,
  OrderSummary,
  Product,
  MutationResult,
  Report,
} from '../domain/models';
export const authService = {
  session: () => request<Session>('/session'),
  login: (login: string, password: string) =>
    request<{ user: User }>('/login', { method: 'POST', body: JSON.stringify({ login, password }) }),
  setup: (name: string, login: string, password: string) =>
    request<{ user: User }>('/setup', {
      method: 'POST',
      body: JSON.stringify({ name, login, password }),
    }),
  logout: () => request('/logout', { method: 'POST', body: '{}' }),
};
export const shopService = {
  state: (signal?: AbortSignal) => request<ShopState>('/state', { signal }),
  products: (signal?: AbortSignal) => request<Product[]>('/products', { signal }),
  order: (id: number, signal?: AbortSignal) => request<Order>('/orders/' + id, { signal }),
  completedOrders: (signal?: AbortSignal) => request<OrderSummary[]>('/orders?status=closed', { signal }),
  createOrder: (data: unknown) => mutate<MutationResult>('POST', '/orders', data),
  updateOrder: (id: number, data: unknown) => mutate<MutationResult>('PATCH', '/orders/' + id, data),
  deleteOrder: (id: number, data: unknown) => mutate<MutationResult>('DELETE', '/orders/' + id, data),
  addItems: (id: number, data: unknown) =>
    mutate<MutationResult>('POST', '/orders/' + id + '/items', data),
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
  addStaff: (data: unknown) => mutate<User>('POST', '/staff', data),
  removeStaff: (id: number) => mutate<Record<string, never>>('DELETE', '/staff/' + id, {}),
  report: (period: string | { from: string; to: string }, signal?: AbortSignal) =>
    request<Report>('/reports?' + new URLSearchParams(
      typeof period === 'string' ? { period } : period,
    ), { signal }),
  closeDay: (data: unknown) => mutate<MutationResult>('POST', '/days/close', data),
};
