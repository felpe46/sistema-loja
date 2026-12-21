export interface User {
  id: number;
  name: string;
  login: string;
  role: 'admin' | 'staff';
  must_change_password?: boolean;
  mfa_enabled?: boolean;
  email?: string;
  mfa_method?: 'email' | 'totp';
  needs_mfa_setup?: boolean;
}
export interface Session {
  user: User | null;
  setup: boolean;
  local: boolean;
  expires?: number;
  idle_expires?: number;
}
export interface Product {
  id: number;
  name: string;
  category: string;
  price: number;
}
export type OrderType = 'local' | 'delivery' | 'salao';
export interface OrderSummary {
  id: number;
  order_number?: number;
  order_day?: string;
  customer: string;
  order_type: OrderType;
  delivery_phone: string;
  delivery_address: string;
  delivery_number: string;
  delivery_complement: string;
  delivery_neighborhood: string;
  delivery_fee: number;
  delivery_payment_method?: 'Dinheiro' | 'Pix' | 'Cartão' | '';
  delivery_change?: number;
  dispatched_at?: number | null;
  dispatch_message?: string;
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
  order_type?: OrderType;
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
export interface SalesTotals {
  total: number;
  cash: number;
  pix: number;
  card: number;
  unclassified: number;
}
export interface Report {
  period: string;
  from: string;
  to: string;
  days: MovementDay[];
  sales: SalesTotals & { days: (SalesTotals & { day: string })[] };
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
  print_job?: number;
}

export interface PrintJob {
  id: number;
  kind: 'initial' | 'addition' | 'copy';
  created: number;
  status: 'queued' | 'sending' | 'sent' | 'failed' | 'uncertain';
  error: string | null;
}

export interface DispatchPreview {
  message: string;
  whatsapp_url: string;
}
export interface DispatchResult extends DispatchPreview {
  id: number;
  order_number?: number;
  status: 'closed';
}
