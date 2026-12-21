import type { DispatchResult } from '../../domain/models';
import { DispatchNotice, DispatchOrderButton } from './DispatchOrderButton';
import { useCallback, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { shopService } from '../../services/shop';
import { useResource } from '../../shared/useResource';
import { Empty, PageHeader, ResourceStatus } from '../../shared/ui';
import { money, normalize, time } from '../../domain/format';
const orderTabs = [{ type: 'delivery', label: 'Delivery' }, { type: 'local', label: 'Retirada' }] as const;
export function OrdersPage() {
  const [params, setParams] = useSearchParams();
  const selectedType = params.get('tipo') === 'local' ? 'local' : 'delivery';
  const loadCompleted = useCallback((signal: AbortSignal) =>
    selectedType === 'delivery' ? shopService.dispatchedOrders(signal) : Promise.resolve([]), [selectedType]);
  const resource = useResource(shopService.state, 5000),
    completed = useResource(loadCompleted, 15000),
    [query, setQuery] = useState(''),
    [lastDispatch, setLastDispatch] = useState<DispatchResult | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const allOrders = resource.data?.orders ?? [];
  const deliveryCount = allOrders.filter((order) => order.order_type === 'delivery').length;
  const search = normalize(query);
  const orders = allOrders.filter((order) =>
    (order.order_type === 'delivery' ? 'delivery' : 'local') === selectedType &&
    normalize(order.customer).includes(search));
  const dispatchedOrders = completed.data?.filter((order) => order.order_type === 'delivery' &&
    !!order.dispatched_at && normalize(order.customer).includes(search)) ?? [];
  function selectType(type: 'local' | 'delivery') {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (type === 'local') next.set('tipo', type);
      else next.delete('tipo');
      return next;
    });
  }
  return (
    <>
      <PageHeader title={selectedType === 'delivery' ? 'Pedidos do delivery' : 'Pedidos para retirada'} eyebrow="Atendimento">
        <Link className="btn primary" to={'/pedidos/novo?tipo=' + selectedType}>
          ＋ Novo pedido
        </Link>
      </PageHeader>
      <DispatchNotice result={lastDispatch} />
      <section className="box">
        <div className="order-tabs" role="tablist" aria-label="Tipo de atendimento">
          {orderTabs.map(({ type, label }, index) => <button key={type} type="button" role="tab"
            id={'orders-tab-' + type} aria-selected={selectedType === type} aria-controls="orders-panel"
            tabIndex={selectedType === type ? 0 : -1} ref={(node) => { tabRefs.current[index] = node; }}
            onClick={() => selectType(type)} onKeyDown={(event) => {
              const next = event.key === 'Home' ? 0 : event.key === 'End' ? 1
                : event.key === 'ArrowLeft' || event.key === 'ArrowRight' ? 1 - index : null;
              if (next === null) return;
              event.preventDefault(); selectType(orderTabs[next].type); tabRefs.current[next]?.focus();
            }}>
            {label} <span className="order-tab-count">{type === 'delivery' ? deliveryCount : allOrders.length - deliveryCount}</span>
          </button>)}
        </div>
        <div id="orders-panel" role="tabpanel" aria-labelledby={'orders-tab-' + selectedType}>
        <div className="box-top">
          <label className="search">
            <input
              aria-label="Buscar cliente pelo nome"
              placeholder="Buscar cliente pelo nome"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <span className="count" role="status">
            {orders.length + (selectedType === 'delivery' ? dispatchedOrders.length : 0)} pedidos
          </span>
        </div>
        <ResourceStatus
          loading={resource.loading && !resource.data}
          error={resource.error}
          retry={resource.refresh}
        />
        {selectedType === 'delivery' ? <div className="delivery-section-title"><h2>Pedidos feitos</h2></div> : null}
        {resource.data ? (
          <>
            {orders.length ? (
              <div className="order-grid">
                {orders.map((order) => order.order_type === 'delivery' ? (
                  <article className="order-card delivery-card" key={order.id}>
                    <Link className="delivery-card-link" to={'/pedidos/' + order.id}>
                      <div className="card-top"><span className="number">#{order.order_number ?? order.id}</span><span className="tag">Delivery · Em preparo</span></div>
                      <h3>{order.customer}</h3>
                      <dl className="delivery-card-info">
                        <div><dt>Entregar em</dt><dd>{[order.delivery_address, order.delivery_number].filter(Boolean).join(', ')}</dd>
                          <dd>{[order.delivery_complement, order.delivery_neighborhood].filter(Boolean).join(' · ')}</dd></div>
                        <div><dt>Telefone</dt><dd>{order.delivery_phone}</dd></div>
                      </dl>
                      <p className="delivery-card-meta">{time(order.opened)} · {order.creator_name}</p>
                      <div className="money-line"><span>Total do pedido</span><strong>{money(order.total)}</strong></div>
                    </Link>
                    <DispatchOrderButton order={order} onDispatched={async (result) => {
                      setLastDispatch(result);
                      await Promise.all([resource.refresh(true), completed.refresh(true)]);
                    }} />
                  </article>
                ) : (
                  <Link className="order-card" key={order.id} to={'/pedidos/' + order.id}>
                    <div className="card-top">
                      <span className="number">#{order.order_number ?? order.id}</span>
                      <span className="tag">{order.paid ? 'Parcialmente pago' : 'Em aberto'}</span>
                    </div>
                    <h3>{order.customer}</h3>
                    <p>
                      {time(order.opened)} · {order.creator_name}
                    </p>
                    <div className="money-line">
                      <span>Saldo a receber</span>
                      <strong>{money(order.balance)}</strong>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <Empty title={query ? selectedType === 'delivery' ? 'Nenhum pedido feito encontrado' : 'Nenhum pedido encontrado'
                : selectedType === 'delivery' ? 'Nenhum delivery em preparo' : 'Nenhum pedido para retirada em aberto'}>
                {selectedType === 'delivery' ? 'Os pedidos aparecem aqui até o despacho.' : 'Os pedidos para retirada ficam aqui até a finalização.'}
              </Empty>
            )}
          </>
        ) : null}
        {selectedType === 'delivery' ? <section className="delivery-dispatched" aria-labelledby="delivery-dispatched-title">
          <div className="delivery-section-title"><h2 id="delivery-dispatched-title">Pedidos despachados</h2></div>
          <ResourceStatus loading={completed.loading && !completed.data} error={completed.error} retry={completed.refresh} />
          {completed.data ? dispatchedOrders.length ? <div className="order-grid">
            {dispatchedOrders.map((order) => <Link className="order-card dispatched-card" key={order.id} to={'/pedidos/' + order.id}>
              <div className="card-top"><span className="number">#{order.order_number ?? order.id}</span><span className="tag">Despachado</span></div>
              <h3>{order.customer}</h3>
              <p>Despachado em {time(order.dispatched_at ?? order.finished ?? order.opened)}</p>
              <p>{[order.delivery_address, order.delivery_number, order.delivery_neighborhood].filter(Boolean).join(', ')}</p>
              <div className="money-line"><span>Total do pedido</span><strong>{money(order.total)}</strong></div>
            </Link>)}
          </div> : <Empty title={query ? 'Nenhum pedido despachado encontrado' : 'Nenhum pedido despachado'}>
            {query ? 'Tente outro nome.' : 'Os pedidos despachados aparecerão aqui.'}
          </Empty> : null}
        </section> : null}
        </div>
      </section>
    </>
  );
}
