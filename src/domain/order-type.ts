import type { OrderType } from './models';

export const orderLabels: Record<OrderType, string> = {
  delivery: 'Delivery', local: 'Retirada', salao: 'Salão',
};

export function defaultOrderType(): OrderType {
  return typeof window !== 'undefined'
    && window.matchMedia?.('(max-width: 730px), (pointer: coarse) and (max-width: 1024px)').matches
    ? 'salao' : 'delivery';
}

export function orderType(value: string | null, fallback: OrderType = 'delivery'): OrderType {
  return value === 'salao' || value === 'local' || value === 'delivery' ? value : fallback;
}

export function orderBoardUrl(type?: OrderType) {
  return type ? '/pedidos?tipo=' + type : '/pedidos';
}
