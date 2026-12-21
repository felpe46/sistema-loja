import type { DispatchResult } from '../../domain/models';
import { DispatchNotice, DispatchOrderButton } from './DispatchOrderButton';
import { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { createOrderBoardLoader } from '../../services/shop';
import { useOrderResource } from './useOrderUpdates';
import { Empty, PageHeader, ResourceStatus } from '../../shared/ui';
import { money, normalize, time } from '../../domain/format';
import { defaultOrderType, orderLabels, orderType } from '../../domain/order-type';
import type { OrderType } from '../../domain/models';
import { PrintPending } from './PrintJobs';
const orderTabs = ['delivery', 'local', 'salao'] as const;
const titles = { delivery: 'Pedidos do delivery', local: 'Pedidos para retirada', salao: 'Pedidos do Salão' };
export function OrdersPage() {
  const [params, setParams] = useSearchParams();
  const selectedType = orderType(params.get('tipo'), defaultOrderType());
  const [loadBoard] = useState(createOrderBoardLoader);
  const resource = useOrderResource(loadBoard),
    [query, setQuery] = useState(''),
    [lastDispatch, setLastDispatch] = useState<DispatchResult | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const allOrders = resource.data?.orders ?? [];
  const search = normalize(query);
  const orders = allOrders.filter((order) =>
    order.order_type === selectedType &&
    normalize(order.customer).includes(search));
  const dispatchedOrders = resource.data?.dispatched.filter((order) => normalize(order.customer).includes(search)) ?? [];
  function selectType(type: OrderType) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set('tipo', type);
      return next;
    });
  }
  return (
    <>
      <PageHeader title={titles[selectedType]} eyebrow="Atendimento">
        <Link className="btn primary" to={'/pedidos/novo?tipo=' + selectedType}>
          ＋ Novo pedido
        </Link>
      </PageHeader>
      <DispatchNotice result={lastDispatch} />
      <section className="box">
        <div className="order-tabs" role="tablist" aria-label="Tipo de atendimento">
          {orderTabs.map((type, index) => <button key={type} type="button" role="tab"
            id={'orders-tab-' + type} aria-selected={selectedType === type} aria-controls="orders-panel"
            tabIndex={selectedType === type ? 0 : -1} ref={(node) => { tabRefs.current[index] = node; }}
            onClick={() => selectType(type)} onKeyDown={(event) => {
              const last = orderTabs.length - 1;
              const next = event.key === 'Home' ? 0 : event.key === 'End' ? last
                : event.key === 'ArrowLeft' ? (index + last) % orderTabs.length
                : event.key === 'ArrowRight' ? (index + 1) % orderTabs.length : null;
              if (next === null) return;
              event.preventDefault(); selectType(orderTabs[next]); tabRefs.current[next]?.focus();
            }}>
            {orderLabels[type]} <span className="order-tab-count">{allOrders.filter((order) => order.order_type === type).length}</span>
          </button>)}
        </div>
        <div id="orders-panel" role="tabpanel" aria-labelledby={'orders-tab-' + selectedType}>
        {selectedType === 'salao' ? <PrintPending /> : null}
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
                      if (!resource.live) await resource.refresh(true);
                    }} />
                  </article>
                ) : (
                  <Link className="order-card" key={order.id} to={'/pedidos/' + order.id}>
                    <div className="card-top">
                      <span className="number">#{order.order_number ?? order.id}</span>
                      <span className="tag">{order.paid ? 'Parcialmente pago' : selectedType === 'salao' ? 'A pagar' : 'Em aberto'}</span>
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
                : selectedType === 'delivery' ? 'Nenhum delivery em preparo' : selectedType === 'salao'
                  ? 'Nenhum pedido do Salão a pagar' : 'Nenhum pedido para retirada em aberto'}>
                {selectedType === 'delivery' ? 'Os pedidos aparecem aqui até o despacho.' : 'Os pedidos ficam aqui até a quitação.'}
              </Empty>
            )}
          </>
        ) : null}
        {selectedType === 'delivery' ? <section className="delivery-dispatched" aria-labelledby="delivery-dispatched-title">
          <div className="delivery-section-title"><h2 id="delivery-dispatched-title">Pedidos despachados</h2></div>
          {resource.data ? dispatchedOrders.length ? <div className="order-grid">
            {dispatchedOrders.map((order) => <Link className="order-card dispatched-card" key={order.id} to={'/pedidos/' + order.id}>
              <div className="card-top"><span className="number">#{order.order_number ?? order.id}</span><span className="tag">Despachado</span></div>
              <h3>{order.customer}</h3>
              <p>Despachado em {time(order.dispatched_at)}</p>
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
