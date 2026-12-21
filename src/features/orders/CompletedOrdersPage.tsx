import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { shopService } from '../../services/shop';
import { useOrderResource } from './useOrderUpdates';
import { BackLink, Empty, PageHeader, ResourceStatus } from '../../shared/ui';
import { dateLabel, money } from '../../domain/format';
import { orderLabels } from '../../domain/order-type';

export function CompletedOrdersPage() {
  const [input, setInput] = useState('');
  const [{ query, page }, setFilter] = useState({ query: '', page: 1 });
  const pending = input.trim() !== query;
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => setFilter({ query: input.trim(), page: 1 }), 300);
    return () => window.clearTimeout(timer);
  }, [input, pending]);
  const load = useCallback((signal: AbortSignal) => shopService.orderHistory(query, page, signal), [query, page]);
  const resource = useOrderResource(load), orders = resource.data?.items ?? [];
  return (
    <>
      <PageHeader title="Pedidos Finalizados" eyebrow="Atendimento">
        <BackLink to="/pedidos" label="Ver pedidos em aberto" />
      </PageHeader>
      <section className="box">
        <div className="box-top">
          <label className="search">
            <input
              aria-label="Buscar pedido finalizado por nome ou número"
              placeholder="Buscar cliente ou número do pedido"
              value={input}
              maxLength={80}
              onChange={(event) => setInput(event.target.value)}
            />
          </label>
          <span className="count" role="status">{resource.data?.total ?? 0} pedidos finalizados</span>
        </div>
        <ResourceStatus loading={pending || (resource.loading && !resource.data)}
          error={resource.error} retry={resource.refresh} />
        {!pending && resource.data ? orders.length ? (
          <div className="order-grid">
            {orders.map((order) => (
              <Link className="order-card" key={order.id} to={'/pedidos/' + order.id}>
                <div className="card-top">
                  <span className="number">#{order.order_number ?? order.id}</span>
                  <span className="tag">{order.dispatched_at ? 'Delivery despachado' : order.order_type === 'salao' ? 'Salão · Pago' : 'Finalizado'}</span>
                </div>
                <h3>{order.customer}</h3>
                <p>{order.creator_name}{order.order_type === 'local' ? ' · ' + orderLabels.local : ''}</p>
                <p>Dia de movimento: {dateLabel(order.finish_day ?? '')}</p>
                <div className="money-line">
                  <span>Total do pedido</span>
                  <strong>{money(order.total)}</strong>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <Empty title={query ? 'Nenhum pedido encontrado' : 'Nenhum pedido finalizado'}>
            {query ? 'Tente outro nome ou número.' : 'Os pedidos aparecem aqui após a finalização ou o despacho.'}
          </Empty>
        ) : null}
        {!pending && resource.data && (page > 1 || page * resource.data.pageSize < resource.data.total) ?
          <nav className="actions padded" aria-label="Páginas de pedidos finalizados">
            <button type="button" className="btn secondary" disabled={page <= 1} onClick={() => setFilter({ query, page: page - 1 })}>Anterior</button>
            <span>Página {page} de {Math.ceil(resource.data.total / resource.data.pageSize)}</span>
            <button type="button" className="btn secondary" disabled={page * resource.data.pageSize >= resource.data.total} onClick={() => setFilter({ query, page: page + 1 })}>Próxima</button>
          </nav> : null}
      </section>
    </>
  );
}
