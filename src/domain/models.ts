export interface User {
  id: number;
  name: string;
  login: string;
  role: 'admin' | 'staff';
}
export interface Session {
  user: User | null;
  setup: boolean;
  local: boolean;
}
export interface Product {
  id: number;
  name: string;
  category: string;
  price: number;
}
export interface OrderSummary {
  id: number;
  customer: string;
  creator: number;
  creator_name: string;
  opened: number;
  status: 'open' | 'closed' | 'cancelled' | 'deleted';
  finished: number | null;
  finish_day: string | null;
  version: number;
  total: number;
  paid: number;
  balance: number;
}
export interface OrderLine {
  id: number;
  order_id: number;
  product: number;
  name: string;
  price: number;
  qty: number;
  notes: string;
}
export interface Payment {
  id: number;
  order_id: number;
  user_id: number;
  day: string;
  at: number;
  method: 'Dinheiro' | 'Pix' | 'Cartão';
  amount: number;
  reversal_of: number | null;
  reason: string | null;
  operator: string;
  customer?: string;
}
export interface Change {
  id: number;
  user_id: number;
  at: number;
  description: string;
  reason: string | null;
  operator: string;
}
export interface Order extends OrderSummary {
  lines: OrderLine[];
  payments: Payment[];
  changes: Change[];
}
export interface ShopState {
  user: User;
  day: string;
  today: string;
  canClose: boolean;
  products: Product[];
  orders: OrderSummary[];
  staff: User[];
}
export interface MovementDay {
  day: string;
  closed: number | null;
  mode: 'manual' | 'automatic' | null;
  operator: string | null;
  total: number;
  cash: number;
  pix: number;
  card: number;
}
export interface Report {
  period: string;
  from: string;
  to: string;
  days: MovementDay[];
  orders: OrderSummary[];
  payments: Payment[];
}
export interface DraftItem {
  key: string;
  product: number;
  name: string;
  price: number;
  qty: number;
  notes: string;
}
export interface MutationResult {
  id?: number;
  status?: OrderSummary['status'];
}
