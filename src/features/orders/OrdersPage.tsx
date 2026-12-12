import { useState } from 'react';
import { Link } from 'react-router-dom';
import { shopService } from '../../services/shop';
import { useResource } from '../../shared/useResource';
import { Empty, PageHeader, ResourceStatus } from '../../shared/ui';
import { money, normalize, time } from '../../domain/format';
export function OrdersPage() {
  const resource = useResource(shopService.state, 5000),
    [query, setQuery] = useState('');
  const orders =
    resource.data?.orders.filter((order) => normalize(order.customer).includes(normalize(query))) ?? [];
  return (
    <>
      <PageHeader title="Pedidos em aberto" eyebrow="Atendimento">
        <Link className="btn primary" to="/pedidos/novo">
          ＋ Novo pedido
        </Link>
      </PageHeader>
      <section className="box">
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
            {orders.length} pedidos
          </span>
        </div>
        <ResourceStatus
          loading={resource.loading && !resource.data}
          error={resource.error}
          retry={resource.refresh}
        />
        {resource.data ? (
          <>
            {orders.length ? (
              <div className="order-grid">
                {orders.map((order) => (
                  <Link className="order-card" key={order.id} to={'/pedidos/' + order.id}>
                    <div className="card-top">
                      <span className="number">#{order.id}</span>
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
              <Empty title={query ? 'Nenhum pedido encontrado' : 'Nenhum pedido em aberto'}>
                Os pedidos aparecem aqui até o último pagamento.
              </Empty>
            )}
          </>
        ) : null}
      </section>
    </>
  );
}
