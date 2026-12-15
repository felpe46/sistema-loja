import { useCallback, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { Order, OrderLine, Payment } from '../../domain/models';
import { useSession } from '../auth/useSession';
import { shopService } from '../../services/shop';
import { useResource } from '../../shared/useResource';
import { BackLink, ErrorMessage, Field, Modal, PageHeader, ResourceStatus } from '../../shared/ui';
import { money, parsePrice, priceInput, time } from '../../domain/format';
import { ItemForm } from './ItemForm';

type Operation = {
  type: 'pay' | 'remove' | 'refund' | 'delete' | 'rename';
  order: Order;
  line?: OrderLine;
  payment?: Payment;
};
export function OrderDetailPage() {
  const { id } = useParams(),
    navigate = useNavigate(),
    { state } = useSession();
  const loader = useCallback((signal: AbortSignal) => shopService.order(Number(id), signal), [id]);
  const resource = useResource(loader, 5000),
    [operation, setOperation] = useState<Operation | null>(null),
    [editing, setEditing] = useState<{ order: Order; line: OrderLine } | null>(null);
  const order = resource.data,
    admin = state.session?.user?.role === 'admin';
  async function updated(status?: Order['status']) {
    setOperation(null);
    if (status === 'deleted' || status === 'cancelled') navigate('/pedidos');
    else await resource.refresh(true);
  }
  const editable = order?.status === 'open' || (admin && order?.status === 'closed');
  return (
    <>
      <PageHeader title={order?.customer || 'Pedido'} eyebrow="Atendimento">
        <BackLink to={!admin && order?.status === 'closed' ? '/pedidos-finalizados' : '/pedidos'} />
      </PageHeader>
      <ResourceStatus
        loading={resource.loading && !order}
        error={resource.error}
        retry={resource.refresh}
      />
      {order ? (
        <section className="box order-detail">
          <p className="padded muted">
            Pedido #{order.id} · {time(order.opened)} · Criado por {order.creator_name}
          </p>
          <div className="padded">
            <div className="balance-panel">
              <div>
                <small>Saldo a receber</small>
                <strong>{money(order.balance)}</strong>
              </div>
              <span className="tag">
                {
                  {
                    open: 'Em aberto',
                    closed: 'Finalizado',
                    cancelled: 'Cancelado',
                    deleted: 'Excluído',
                  }[order.status]
                }
              </span>
            </div>
            <div className="section-head">
              <h2>Itens do pedido</h2>
              {editable ? (
                <Link className="text-btn" to={'/pedidos/' + id + '/itens/novo'}>
                  ＋ Adicionar
                </Link>
              ) : null}
            </div>
            {order.lines.map((line) => (
              <div className="line saved-line" key={line.id}>
                <span className="qty">{line.qty}×</span>
                <div className="grow">
                  <strong>{line.name}</strong>
                  <small>{money(line.price)} cada</small>
                  {line.notes ? <p className="item-note">{line.notes}</p> : null}
                </div>
                <b>{money(line.price * line.qty)}</b>
                {editable ? (
                  <div className="item-actions">
                    <button
                      className="icon-btn"
                      aria-label={'Editar ' + line.name}
                      onClick={() => setEditing({ order, line })}
                    >
                      ✎
                    </button>
                    <button
                      className="icon-btn"
                      aria-label={'Retirar ' + line.name}
                      onClick={() => setOperation({ type: 'remove', order, line })}
                    >
                      −
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
            <div className="sum-line">
              <span>Total do pedido</span>
              <b>{money(order.total)}</b>
            </div>
            <h2 className="section-head">Pagamentos</h2>
            {order.payments.length ? (
              order.payments.map((payment) => {
                const left =
                  payment.amount +
                  order.payments
                    .filter((p) => p.reversal_of === payment.id)
                    .reduce((sum, p) => sum + p.amount, 0);
                return (
                  <div key={payment.id} className="line">
                    <div className="grow">
                      <strong>
                        {payment.amount < 0 ? 'Estorno · ' : ''}
                        {payment.method}
                      </strong>
                      <small>
                        {time(payment.at)} · {payment.operator}
                      </small>
                      {payment.reason ? <p className="hint">{payment.reason}</p> : null}
                    </div>
                    <b>{money(payment.amount)}</b>
                    {admin && left > 0 && order.status !== 'deleted' ? (
                      <button
                        className="text-btn"
                        onClick={() => setOperation({ type: 'refund', order, payment })}
                      >
                        Estornar
                      </button>
                    ) : null}
                  </div>
                );
              })
            ) : (
              <p className="muted">Nenhum pagamento registrado.</p>
            )}
            {order.changes.length ? (
              <details>
                <summary>Histórico de alterações</summary>
                {order.changes.map((change) => (
                  <p key={change.id}>
                    {time(change.at)} · {change.description} · {change.operator}
                    {change.reason ? ' · ' + change.reason : ''}
                  </p>
                ))}
              </details>
            ) : null}
          </div>
          <footer className="dialog-foot">
            {admin && editable ? (
              <button className="btn secondary" onClick={() => setOperation({ type: 'rename', order })}>
                Editar pedido
              </button>
            ) : null}
            {admin && order.status !== 'deleted' ? (
              <button
                className="text-btn danger"
                onClick={() => setOperation({ type: 'delete', order })}
              >
                Excluir pedido
              </button>
            ) : null}
            {order.status === 'open' ? (
              <button className="btn primary" onClick={() => setOperation({ type: 'pay', order })}>
                Registrar pagamento
              </button>
            ) : null}
          </footer>
        </section>
      ) : null}
      {editing ? (
        <ItemForm
          name={editing.line.name}
          qty={editing.line.qty}
          notes={editing.line.notes}
          paid={editing.order.payments.length > 0}
          onClose={() => setEditing(null)}
          onSave={async (value) => {
            await shopService.editItem(editing.order.id, editing.line.id, {
              ...value,
              version: editing.order.version,
            });
            setEditing(null);
            await updated();
          }}
        />
      ) : null}
      {operation ? (
        <OperationForm
          key={operation.type + '-' + operation.order.version}
          operation={operation}
          onClose={() => setOperation(null)}
          onSaved={updated}
        />
      ) : null}
    </>
  );
}
function OperationForm({
  operation,
  onClose,
  onSaved,
}: {
  operation: Operation;
  onClose: () => void;
  onSaved: (status?: Order['status']) => Promise<void>;
}) {
  const { type, order, line, payment } = operation;
  const refundable = payment
    ? payment.amount +
      order.payments.filter((p) => p.reversal_of === payment.id).reduce((sum, p) => sum + p.amount, 0)
    : 0;
  const [amount, setAmount] = useState(
      type === 'pay' ? priceInput(order.balance) : priceInput(refundable),
    ),
    [qty, setQty] = useState('1'),
    [name, setName] = useState(order.customer),
    [method, setMethod] = useState('Dinheiro'),
    [reason, setReason] = useState('');
  const [error, setError] = useState(''),
    [fields, setFields] = useState<Record<string, string>>({}),
    [busy, setBusy] = useState(false);
  const titles = {
    pay: 'Registrar pagamento',
    remove: 'Retirar item',
    refund: 'Estornar pagamento',
    delete: 'Excluir pedido',
    rename: 'Editar pedido',
  };
  async function save(event: FormEvent) {
    event.preventDefault();
    const next: Record<string, string> = {},
      value = parsePrice(amount),
      quantity = Number(qty);
    if (
      (type === 'pay' || type === 'refund') &&
      (value === null || value <= 0 || value > (type === 'pay' ? order.balance : refundable))
    )
      next.amount = 'Informe um valor positivo até o saldo disponível.';
    if (
      type === 'remove' &&
      (!Number.isInteger(quantity) || quantity < 1 || quantity > (line?.qty ?? 0))
    )
      next.qty = 'Confira a quantidade a retirar.';
    if (type === 'rename' && !name.trim()) next.name = 'Informe o nome do cliente.';
    if (
      (type === 'delete' || type === 'refund' || (type === 'remove' && order.payments.length > 0)) &&
      !reason.trim()
    )
      next.reason = 'Informe o motivo.';
    setFields(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    setError('');
    try {
      const version = order.version;
      let result;
      if (type === 'pay')
        result = await shopService.pay(order.id, { amount: value, method, balance: order.balance });
      if (type === 'remove' && line)
        result = await shopService.removeItem(order.id, line.id, { qty: quantity, version, reason });
      if (type === 'refund' && payment)
        result = await shopService.refund(order.id, payment.id, { amount: value, reason });
      if (type === 'delete') result = await shopService.deleteOrder(order.id, { version, reason });
      if (type === 'rename')
        result = await shopService.updateOrder(order.id, { version, customer: name });
      await onSaved(result?.status);
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const needsReason =
    type === 'delete' || type === 'refund' || (type === 'remove' && order.payments.length > 0);
  return (
    <Modal
      title={titles[type]}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form onSubmit={save} noValidate>
        <div className="dialog-body">
          {type === 'pay' ? (
            <>
              <p className="hint">
                Saldo de {order.customer}: <b>{money(order.balance)}</b>. Para dividir, registre cada
                parcela recebida.
              </p>
              <Field label="Forma de pagamento" name="payment-method">
                <select id="payment-method" value={method} onChange={(e) => setMethod(e.target.value)}>
                  <option>Dinheiro</option>
                  <option>Pix</option>
                  <option>Cartão</option>
                </select>
              </Field>
            </>
          ) : null}
          {type === 'pay' || type === 'refund' ? (
            <Field
              label={type === 'pay' ? 'Valor recebido (R$)' : 'Valor do estorno (R$)'}
              name="payment-amount"
              error={fields.amount}
            >
              <input
                id="payment-amount"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </Field>
          ) : null}
          {type === 'remove' ? (
            <>
              <p>{line?.name}</p>
              <Field label="Quantidade a retirar" name="remove-qty" error={fields.qty}>
                <input
                  id="remove-qty"
                  type="number"
                  value={qty}
                  min={1}
                  max={line?.qty}
                  onChange={(e) => setQty(e.target.value)}
                />
              </Field>
              <p className="hint">
                O último item retirado cancela o pedido. Valores que ultrapassarem o novo total devem ser
                estornados primeiro.
              </p>
            </>
          ) : null}
          {type === 'rename' ? (
            <Field label="Nome do cliente" name="order-customer" error={fields.name}>
              <input
                id="order-customer"
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
          ) : null}
          {type === 'delete' ? (
            <p>
              Excluir o pedido de {order.customer}? Os {money(order.paid)} recebidos e ainda não
              devolvidos serão estornados no movimento atual.
            </p>
          ) : null}
          {needsReason ? (
            <Field label="Motivo" name="operation-reason" error={fields.reason}>
              <input
                id="operation-reason"
                value={reason}
                maxLength={250}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
          ) : null}
          <ErrorMessage message={error} />
        </div>
        <footer className="dialog-foot">
          <button className="btn secondary" type="button" onClick={onClose} disabled={busy}>
            Voltar
          </button>
          <button className="btn primary" disabled={busy}>
            {busy
              ? 'Salvando…'
              : type === 'delete'
                ? 'Confirmar exclusão'
                : type === 'pay'
                  ? 'Confirmar recebimento'
                  : 'Confirmar'}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
