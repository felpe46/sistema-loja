import type { DraftItem } from '../../domain/models';

export interface SalaoAttempt {
  key: string;
  data: {
    order_type: 'salao';
    customer: string;
    opened?: number;
    items: Pick<DraftItem, 'product' | 'price' | 'qty' | 'notes'>[];
  };
}

export interface SalaoDraft {
  customer: string;
  items: DraftItem[];
  step: 'items' | 'customer';
  attempt: SalaoAttempt | null;
}

export function readSalaoDraft(key: string): SalaoDraft | null {
  if (!key) return null;
  try {
    const draft = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (!draft || draft.expires <= Date.now() || !Array.isArray(draft.items)) {
      localStorage.removeItem(key);
      return null;
    }
    return draft;
  } catch { return null; }
}

export function writeSalaoDraft(key: string, draft: SalaoDraft | null) {
  if (!key) return;
  try {
    if (draft && (draft.customer || draft.items.length)) {
      const days = draft.attempt ? 7 : 1;
      localStorage.setItem(key, JSON.stringify({ ...draft, expires: Date.now() + days * 86400000 }));
    } else localStorage.removeItem(key);
  } catch { /* O formulário permanece utilizável quando o navegador bloqueia o armazenamento. */ }
}
