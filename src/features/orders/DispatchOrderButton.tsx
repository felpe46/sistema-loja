import { useState, type FormEvent } from 'react';
import type { DispatchResult, OrderSummary } from '../../domain/models';
import { shopService } from '../../services/shop';
import { ErrorMessage, Modal } from '../../shared/ui';

export function DispatchNotice({ result }: { result: DispatchResult | null }) {
  return result ? <p className="notice dispatch-notice" role="status">
    Pedido #{result.order_number ?? result.id} movido para Pedidos despachados.
  </p> : null;
}

export function DispatchOrderButton({ order, onDispatched }: {
  order: Pick<OrderSummary, 'id' | 'order_number' | 'customer' | 'version'>;
  onDispatched: (result: DispatchResult) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  return <>
    <button className="btn primary" onClick={() => setOpen(true)}>Despachar pedido</button>
    {open ? <DispatchDialog order={order} onClose={() => setOpen(false)} onDispatched={async (result) => {
      setOpen(false);
      await onDispatched(result);
    }} /> : null}
  </>;
}

function DispatchDialog({ order, onClose, onDispatched }: {
  order: Pick<OrderSummary, 'id' | 'order_number' | 'customer' | 'version'>;
  onClose: () => void;
  onDispatched: (result: DispatchResult) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      await onDispatched(await shopService.dispatch(order.id, order.version));
    } catch (problem) {
      setError((problem as Error).message);
    } finally { setBusy(false); }
  }
  return <Modal title="Despachar pedido" onClose={() => { if (!busy) onClose(); }}>
    <form onSubmit={save}>
      <div className="dialog-body">
        <p>Pedido #{order.order_number ?? order.id} de <strong>{order.customer}</strong>.</p>
        <p className="hint">O pedido será finalizado e aparecerá em Pedidos despachados. Nenhuma mensagem será enviada ao cliente.</p>
        <ErrorMessage message={error} />
      </div>
      <footer className="dialog-foot">
        <button type="button" className="btn secondary" disabled={busy} onClick={onClose}>Voltar</button>
        <button className="btn primary" disabled={busy}>{busy ? 'Despachando…' : 'Confirmar despacho'}</button>
      </footer>
    </form>
  </Modal>;
}
