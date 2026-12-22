import { useCallback, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { PrintJob } from '../../domain/models';
import { time } from '../../domain/format';
import { shopService } from '../../services/shop';
import { useResource } from '../../shared/useResource';
import { ErrorMessage, ResourceStatus } from '../../shared/ui';

const states: Record<PrintJob['status'], string> = {
  queued: 'Na fila', sending: 'Enviando', sent: 'Enviada à impressora',
  failed: 'Falha no envio', uncertain: 'Confira a saída na térmica',
};
const kinds: Record<PrintJob['kind'], string> = {
  initial: 'Comanda inicial', addition: 'Comanda atualizada', copy: 'Reimpressão',
};

export function PrintPending() {
  const { data } = useResource(shopService.printPending, 5000);
  if (!data) return null;
  return <>
    <p className={data.configured ? 'padded muted' : 'notice'}>
      {data.configured ? 'Envio automático de comandas ativo.'
        : 'Impressão automática indisponível. As comandas ficarão na fila.'}
    </p>
    {data.orders.length ? <details className="padded print-pending">
    <summary>{data.orders.length} {data.orders.length === 1 ? 'pedido com impressão pendente' : 'pedidos com impressão pendente'}</summary>
    {data.orders.map((order) => <Link className="report-row" key={order.id} to={'/pedidos/' + order.id}>
      <strong>#{order.order_number} · {order.customer}</strong>
      <span>{order.pending} {order.pending === 1 ? 'comanda' : 'comandas'}</span>
    </Link>)}
    </details> : null}
  </>;
}

export function PrintJobs({ orderId }: { orderId: number }) {
  const load = useCallback((signal: AbortSignal) => shopService.printJobs(orderId, signal), [orderId]);
  const resource = useResource(load, 3500);
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function reprint(job: PrintJob) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await shopService.reprint(orderId, job.id);
      await resource.refresh(true);
      setNotice('Comanda colocada na fila da loja.');
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const jobs = resource.data?.jobs ?? [];
  const [expanded, setExpanded] = useState(false);
  return <section className="box padded print-jobs" aria-label="Impressão de comandas">
    <h2>Comandas</h2>
    <ResourceStatus loading={resource.loading && !resource.data} error={resource.error} retry={resource.refresh} />
    {resource.data && !resource.data.configured ? <p className="notice">Aguardando a conexão da impressão na loja.</p> : null}
    {resource.data && !jobs.length ? <p>Não há comandas na fila para este pedido.</p> : null}
    {(expanded ? jobs : jobs.slice(0, 3)).map((job) => <div className="line print-job" key={job.id}>
      <div className="grow">
        <strong>{kinds[job.kind]} · {time(job.created)}</strong>
        <small>{states[job.status]}</small>
        {job.error ? <small>{job.error}</small> : null}
      </div>
      {['sent', 'failed', 'uncertain'].includes(job.status)
        ? <button className="btn secondary" type="button" disabled={busy} onClick={() => void reprint(job)}>
          {job.status === 'failed' ? 'Tentar novamente' : 'Reimprimir'}
        </button> : null}
    </div>)}
    {jobs.length > 3 ? <button className="text-btn" type="button" aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>{expanded ? 'Mostrar recentes' : 'Ver todas as comandas'}</button> : null}
    {notice ? <p role="status">{notice}</p> : null}
    <ErrorMessage message={error} />
  </section>;
}
