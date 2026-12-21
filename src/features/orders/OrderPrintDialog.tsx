import { createPortal } from 'react-dom';
import { useCallback } from 'react';
import type { Order } from '../../domain/models';
import { money } from '../../domain/format';
import { Modal, ResourceStatus } from '../../shared/ui';
import { useResource } from '../../shared/useResource';
import { shopService } from '../../services/shop';

export function LoadOrderPrintDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const loader = useCallback((signal: AbortSignal) => shopService.order(id, signal), [id]);
  const resource = useResource(loader);
  if (resource.data) return <OrderPrintDialog order={resource.data} onClose={onClose} />;
  return createPortal(<Modal title="Imprimir comanda" onClose={onClose}>
    <div className="dialog-body"><ResourceStatus {...resource} retry={resource.refresh} /></div>
    <footer className="dialog-foot"><button type="button" className="btn secondary" onClick={onClose}>Voltar</button></footer>
  </Modal>, document.body);
}

export function OrderPrintDialog({ order, onClose }: { order: Order; onClose: () => void }) {
  const delivery = order.order_type === 'delivery';
  const methods = [...new Set(order.payments.filter((payment) => payment.amount > 0 &&
    payment.amount + order.payments.filter((refund) => refund.reversal_of === payment.id).reduce((sum, refund) => sum + refund.amount, 0) > 0)
    .map((payment) => payment.method))];
  const payment = delivery ? order.delivery_payment_method || methods.join(' + ') || 'Não informado' : methods.join(' + ') || 'Em aberto';
  const phone = order.delivery_phone?.replace(/\D/g, '') ?? '';
  const formattedPhone = /^(\d{2})(\d{4,5})(\d{4})$/.test(phone)
    ? phone.replace(/^(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3') : order.delivery_phone;
  const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'America/Maceio' }).format(order.opened);
  const hour = new Intl.DateTimeFormat('pt-BR', { timeStyle: 'short', timeZone: 'America/Maceio' }).format(order.opened);
  const orderNumber = String(order.order_number ?? order.id);
  return createPortal(<Modal title="Imprimir comanda" onClose={onClose}>
    <div className="dialog-body receipt-preview">
      <article className="order-receipt" aria-label={'Comanda do pedido #' + orderNumber}>
        <header>
          <div className="receipt-masthead">
            <span className="receipt-number" aria-label={'Número do pedido #' + orderNumber}
              style={{ fontSize: Math.min(26, 96 / orderNumber.length) }}>{orderNumber}</span>
            <p className="receipt-brand">Mac Burguer do<br />Joaquim</p>
          </div>
          <div className="receipt-order-heading">
            <h3>PEDIDO</h3>
            <p>{date} · {hour}</p>
          </div>
          {order.status === 'cancelled' || order.status === 'deleted' ? <p className="receipt-warning">{order.status === 'deleted' ? 'EXCLUÍDO' : 'CANCELADO'}</p> : null}
        </header>
        <section className="receipt-items" aria-label="Itens da comanda">
          <h4>ITENS:</h4>
          {order.lines.map((line) => <div className="receipt-line" key={line.id}>
            <p className="receipt-item-name">{line.qty}x {line.name}</p>
            <p className="receipt-item-value">{money(line.price * line.qty)}</p>
            {line.notes ? <p className="receipt-note">Obs.: {line.notes}</p> : null}
          </div>)}
        </section>
        <div className="receipt-customer">
          <p><strong>CLIENTE:</strong> {order.customer}</p>
          {delivery ? <p className="receipt-phone">{formattedPhone}</p> : null}
        </div>
        {delivery ? <section className="receipt-address" aria-label="Endereço de entrega">
          <h4>ENTREGAR EM:</h4>
          <p>{[order.delivery_address, order.delivery_number].filter(Boolean).join(', ')}</p>
          {order.delivery_complement ? <p>{order.delivery_complement}</p> : null}
          {order.delivery_neighborhood ? <p>Bairro {order.delivery_neighborhood}</p> : null}
        </section> : null}
        <dl className="receipt-totals">
          <div><dt>SUBTOTAL:</dt><dd>{money(order.total - (order.lines.length ? order.delivery_fee || 0 : 0))}</dd></div>
          {delivery ? <div><dt>ENTREGA:</dt><dd>{money(order.lines.length ? order.delivery_fee : 0)}</dd></div> : null}
          <div className="receipt-total"><dt>TOTAL:</dt><dd>{money(order.total)}</dd></div>
          {delivery && order.delivery_payment_method === 'Dinheiro' && !!order.delivery_change ?
            <div className="receipt-change"><dt>TROCO:</dt><dd>{money(order.delivery_change)}</dd></div> : null}
          {!delivery ? <>
            <div><dt>Valor recebido</dt><dd>{money(order.paid)}</dd></div>
            <div><dt>Saldo a receber</dt><dd>{money(order.balance)}</dd></div>
          </> : null}
        </dl>
        <section className="receipt-payment" aria-label="Pagamento da comanda">
          <h4>PAGAMENTO</h4>
          <p>{payment.toLocaleUpperCase('pt-BR')}</p>
        </section>
      </article>
    </div>
    <footer className="dialog-foot">
      <button type="button" className="btn secondary" onClick={onClose}>Voltar</button>
      <button type="button" className="btn primary" onClick={() => window.print()}>Imprimir</button>
    </footer>
  </Modal>, document.body);
}
