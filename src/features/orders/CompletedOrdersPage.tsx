import { useState } from 'react';
import { Link } from 'react-router-dom';
import { shopService } from '../../services/shop';
import { useResource } from '../../shared/useResource';
import { BackLink, Empty, PageHeader, ResourceStatus } from '../../shared/ui';
import { dateLabel, money, normalize } from '../../domain/format';

export function CompletedOrdersPage() {
  const resource = useResource(shopService.completedOrders, 5000),
    [query, setQuery] = useState('');
  const search = normalize(query),
    orders = resource.data?.filter((order) =>
      normalize(order.customer).includes(search) || String(order.order_number ?? order.id).includes(search.replace(/^#/, '')),
    ) ?? [];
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
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <span className="count" role="status">{orders.length} pedidos finalizados</span>
        </div>
        <ResourceStatus loading={resource.loading && !resource.data}
          error={resource.error} retry={resource.refresh} />
        {resource.data ? orders.length ? (
          <div className="order-grid">
            {orders.map((order) => (
              <Link className="order-card" key={order.id} to={'/pedidos/' + order.id}>
                <div className="card-top">
                  <span className="number">#{order.order_number ?? order.id}</span>
                  <span className="tag">{order.dispatched_at ? 'Delivery despachado' : 'Finalizado'}</span>
                </div>
                <h3>{order.customer}</h3>
                <p>{order.creator_name}</p>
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
      </section>
    </>
  );
}
