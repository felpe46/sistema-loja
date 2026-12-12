import { useState, type FormEvent } from 'react';
import type { Product } from '../../domain/models';
import { shopService } from '../../services/shop';
import { useResource } from '../../shared/useResource';
import { Empty, ErrorMessage, Field, Modal, PageHeader, ResourceStatus } from '../../shared/ui';
import { normalize, time } from '../../domain/format';
export function InventoryPage() {
  const resource = useResource(shopService.inventory, 5000),
    [query, setQuery] = useState(''),
    [low, setLow] = useState(false),
    [editing, setEditing] = useState<{ product: Product; config: boolean } | null>(null);
  const products =
    resource.data?.products.filter(
      (product) =>
        normalize(product.name + ' ' + product.category).includes(normalize(query)) &&
        (!low || (!!product.stock_enabled && product.stock <= product.stock_minimum)),
    ) ?? [];
  return (
    <>
      <PageHeader title="Estoque" />
      <section className="box">
        <div className="box-top">
          <label className="search">
            <input
              value={query}
              placeholder="Buscar produto ou categoria"
              aria-label="Buscar no estoque"
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <label className="check-label">
            <input type="checkbox" checked={low} onChange={(e) => setLow(e.target.checked)} />
            Estoque baixo
          </label>
        </div>
        <ResourceStatus
          loading={resource.loading && !resource.data}
          error={resource.error}
          retry={resource.refresh}
        />
        {products.map((product) => (
          <div className="row stock-row" key={product.id}>
            <div className="grow">
              <strong>{product.name}</strong>
              <small>
                {product.category} ·{' '}
                {product.stock_enabled ? 'Mínimo: ' + product.stock_minimum : 'Controle desativado'}
              </small>
            </div>
            <span
              className={
                'tag ' +
                (product.stock_enabled && product.stock <= product.stock_minimum ? 'stock-low' : '')
              }
            >
              {product.stock_enabled ? product.stock + ' un.' : 'Sem controle'}
            </span>
            <div className="actions">
              <button className="text-btn" onClick={() => setEditing({ product, config: true })}>
                Configurar
              </button>
              {product.stock_enabled ? (
                <button className="btn secondary" onClick={() => setEditing({ product, config: false })}>
                  Entrada / saída
                </button>
              ) : null}
            </div>
          </div>
        ))}
        {resource.data && !products.length ? <Empty title="Nenhum produto encontrado" /> : null}
      </section>
      <section className="box inventory-history">
        <div className="box-top">
          <h2>Últimas movimentações</h2>
        </div>
        {resource.data?.movements.length ? (
          resource.data.movements.map((movement) => (
            <div className="row" key={movement.id}>
              <div className="grow">
                <strong>{movement.product_name}</strong>
                <small>
                  {time(movement.at)} · {movement.operator}
                  {movement.order_id ? ' · Pedido #' + movement.order_id : ''}
                </small>
                <p className="hint">{movement.reason}</p>
              </div>
              <b>
                {movement.delta > 0 ? '+' : ''}
                {movement.delta} un.
              </b>
            </div>
          ))
        ) : (
          <Empty title="Nenhuma movimentação registrada" />
        )}
      </section>
      {editing ? (
        <StockForm
          product={editing.product}
          config={editing.config}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await resource.refresh(true);
          }}
        />
      ) : null}
    </>
  );
}
function StockForm({
  product,
  config,
  onClose,
  onSaved,
}: {
  product: Product;
  config: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [enabled, setEnabled] = useState(!!product.stock_enabled),
    [balance, setBalance] = useState(String(product.stock)),
    [minimum, setMinimum] = useState(String(product.stock_minimum)),
    [quantity, setQuantity] = useState('1'),
    [direction, setDirection] = useState('in'),
    [reason, setReason] = useState('');
  const [error, setError] = useState(''),
    [fields, setFields] = useState<Record<string, string>>({}),
    [busy, setBusy] = useState(false);
  async function save(event: FormEvent) {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!reason.trim()) next.reason = 'Informe o motivo da movimentação.';
    for (const [key, value, min] of config
      ? ([
          ['balance', balance, 0],
          ['minimum', minimum, 0],
        ] as const)
      : ([['quantity', quantity, 1]] as const)) {
      if (!/^\d+$/.test(value) || Number(value) < min)
        next[key] = 'Informe uma quantidade inteira válida.';
    }
    setFields(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    setError('');
    try {
      if (config)
        await shopService.stockConfig(product.id, {
          enabled,
          balance: Number(balance),
          minimum: Number(minimum),
          version: product.stock_version,
          reason,
        });
      else await shopService.stockMove(product.id, { qty: Number(quantity), direction, reason });
      await onSaved();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={config ? 'Configurar estoque' : 'Registrar movimentação'}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form onSubmit={save} noValidate>
        <div className="dialog-body">
          <p>
            {product.name} · Saldo atual: {product.stock}
          </p>
          {config ? (
            <>
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                />
                Controlar estoque deste produto
              </label>
              <Field label="Saldo contado" name="stock-balance" error={fields.balance}>
                <input
                  id="stock-balance"
                  type="number"
                  min={0}
                  value={balance}
                  onChange={(e) => setBalance(e.target.value)}
                />
              </Field>
              <Field label="Estoque mínimo" name="stock-minimum" error={fields.minimum}>
                <input
                  id="stock-minimum"
                  type="number"
                  min={0}
                  value={minimum}
                  onChange={(e) => setMinimum(e.target.value)}
                />
              </Field>
            </>
          ) : (
            <>
              <Field label="Tipo de movimentação" name="stock-direction">
                <select
                  id="stock-direction"
                  value={direction}
                  onChange={(e) => setDirection(e.target.value)}
                >
                  <option value="in">Entrada</option>
                  <option value="out">Saída</option>
                </select>
              </Field>
              <Field label="Quantidade" name="stock-quantity" error={fields.quantity}>
                <input
                  id="stock-quantity"
                  type="number"
                  min={1}
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                />
              </Field>
            </>
          )}
          <Field label="Motivo" name="stock-reason" error={fields.reason}>
            <input
              id="stock-reason"
              value={reason}
              maxLength={250}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <ErrorMessage message={error} />
        </div>
        <footer className="dialog-foot">
          <button type="button" className="btn secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button className="btn primary" disabled={busy}>
            {busy ? 'Salvando…' : 'Salvar movimentação'}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
