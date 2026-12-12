import { useCallback, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { DraftItem, Product } from '../../domain/models';
import { shopService } from '../../services/shop';
import { useResource } from '../../shared/useResource';
import { BackLink, Empty, ErrorMessage, Field, PageHeader, ResourceStatus } from '../../shared/ui';
import { money, normalize } from '../../domain/format';
import { ProductBrowser } from '../products/ProductBrowser';
import { ItemForm } from './ItemForm';
export function OrderEditor() {
  const { id } = useParams(),
    navigate = useNavigate(),
    resource = useResource(shopService.state, 5000);
  const [customer, setCustomer] = useState(''),
    [items, setItems] = useState<DraftItem[]>([]),
    [editing, setEditing] = useState<{ product: Product; item?: DraftItem } | null>(null);
  const [error, setError] = useState(''),
    [nameError, setNameError] = useState(''),
    [busy, setBusy] = useState(false);
  const total = items.reduce((sum, item) => sum + item.price * item.qty, 0);
  const similar =
    resource.data?.orders.filter(
      (order) => customer.trim() && normalize(order.customer).includes(normalize(customer)),
    ) ?? [];
  const saveItem = useCallback(
    (value: { qty: number; notes: string }) => {
      if (!editing) return;
      const current = editing.item;
      const next = {
        key: current?.key ?? String(Date.now()) + '-' + Math.random(),
        product: editing.product.id,
        name: editing.product.name,
        price: current?.price ?? editing.product.price,
        qty: value.qty,
        notes: value.notes.trim(),
      };
      const base = items.filter((item) => item.key !== current?.key);
      const existing = base.find(
        (item) =>
          item.product === next.product && item.price === next.price && item.notes === next.notes,
      );
      if (existing && existing.qty + next.qty > 999) throw Error('Limite de 999 unidades por item.');
      setItems(
        existing
          ? base.map((item) =>
              item.key === existing.key ? { ...item, qty: item.qty + next.qty } : item,
            )
          : [...base, next],
      );
    },
    [editing, items],
  );
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!id && !customer.trim()) {
      setNameError('Informe o nome do cliente.');
      return;
    }
    if (!items.length) {
      setError('Adicione pelo menos um produto.');
      return;
    }
    setBusy(true);
    setError('');
    setNameError('');
    try {
      const data = {
        customer,
        items: items.map(({ product, price, qty, notes }) => ({ product, price, qty, notes })),
      };
      const result = id
        ? await shopService.addItems(Number(id), data)
        : await shopService.createOrder(data);
      navigate('/pedidos/' + result.id);
    } catch (problem) {
      setError((problem as Error).message);
      void resource.refresh(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader title={id ? 'Adicionar produtos' : 'Novo pedido'} eyebrow="Atendimento">
        <BackLink to={id ? '/pedidos/' + id : '/pedidos'} />
      </PageHeader>
      <ResourceStatus
        loading={resource.loading && !resource.data}
        error={resource.error}
        retry={resource.refresh}
      />
      {resource.data ? (
        <form onSubmit={save} className="box padded order-editor" noValidate>
          {!id ? (
            <>
              <Field label="Nome do cliente" name="customer" error={nameError}>
                <input
                  id="customer"
                  value={customer}
                  onChange={(e) => setCustomer(e.target.value)}
                  maxLength={80}
                  autoComplete="off"
                  aria-describedby={nameError ? 'customer-error' : undefined}
                />
              </Field>
              {similar.length ? (
                <div className="similar">
                  <strong>Pedidos já abertos</strong>
                  {similar.map((order) => (
                    <Link key={order.id} className="report-row" to={'/pedidos/' + order.id}>
                      {order.customer} · #{order.id} <b>{money(order.balance)}</b>
                    </Link>
                  ))}
                  <small>Continue para abrir outro pedido com esse nome.</small>
                </div>
              ) : null}
            </>
          ) : null}
          <div className="editor-columns">
            <section>
              <h2>Cardápio</h2>
              <ProductBrowser
                products={resource.data.products}
                compact
                action={(product) => (
                  <button
                    type="button"
                    className="icon-btn product-add"
                    aria-label={'Adicionar ' + product.name}
                    disabled={!!product.stock_enabled && product.stock <= 0}
                    onClick={() => setEditing({ product })}
                  >
                    ＋
                  </button>
                )}
              />
            </section>
            <section className="cart-summary">
              <h2>Itens selecionados</h2>
              {items.length ? (
                items.map((item) => (
                  <div key={item.key} className="cart-line">
                    <div className="grow">
                      <strong>
                        {item.qty} × {item.name}
                      </strong>
                      {item.notes ? <p className="item-note">{item.notes}</p> : null}
                      <div className="cart-actions">
                        <button
                          type="button"
                          className="text-btn"
                          onClick={() => {
                            const product = resource.data?.products.find(
                              (product) => product.id === item.product,
                            );
                            if (product) setEditing({ product, item });
                          }}
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          className="text-btn danger"
                          onClick={() => setItems(items.filter((value) => value.key !== item.key))}
                        >
                          Remover
                        </button>
                      </div>
                    </div>
                    <b>{money(item.price * item.qty)}</b>
                  </div>
                ))
              ) : (
                <Empty title="Selecione os produtos" />
              )}
            </section>
          </div>
          <ErrorMessage message={error} />
          <footer className="editor-footer">
            <div>
              <small>Quantidade e valor</small>
              <strong>
                {items.reduce((sum, item) => sum + item.qty, 0)} · {money(total)}
              </strong>
            </div>
            <button className="btn primary" disabled={busy || !items.length}>
              {busy ? 'Salvando…' : id ? 'Adicionar ao pedido' : 'Abrir pedido'}
            </button>
          </footer>
        </form>
      ) : null}
      {editing ? (
        <ItemForm
          name={editing.product.name}
          qty={editing.item?.qty}
          notes={editing.item?.notes}
          onSave={saveItem}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </>
  );
}
