import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { shopService } from '../../services/shop';
import { useResource } from '../../shared/useResource';
import { Empty, ErrorMessage, Modal, PageHeader, ResourceStatus } from '../../shared/ui';
import { dateLabel, money, time } from '../../domain/format';
import { PeriodField } from './PeriodField';
export function ReportsPage() {
  const state = useResource(shopService.state),
    [from, setFrom] = useState(''),
    [to, setTo] = useState(''),
    [month, setMonth] = useState(''),
    [mode, setMode] = useState<'date' | 'month'>('date'),
    [tab, setTab] = useState<'orders' | 'payments'>('orders');
  const today = state.data?.today || '',
    defaultDay = state.data ? (state.data.day > today ? today : state.data.day) : '',
    activeFrom = from || defaultDay,
    activeTo = to || defaultDay,
    activeMonth = month || activeFrom.slice(0, 7),
    rangeError = mode === 'date' && activeFrom > activeTo
      ? 'A data Até deve ser igual ou posterior à data De.' : '';
  const loader = useCallback(
    (signal: AbortSignal) => {
      if (mode === 'month')
        return activeMonth ? shopService.report(activeMonth, signal) : Promise.resolve(null);
      if (!activeFrom || !activeTo || rangeError) return Promise.resolve(null);
      return shopService.report(
        activeFrom === activeTo ? activeFrom : { from: activeFrom, to: activeTo }, signal,
      );
    },
    [mode, activeFrom, activeTo, activeMonth, rangeError],
  );
  const resource = useResource(loader),
    [closing, setClosing] = useState<Awaited<ReturnType<typeof shopService.report>> | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const report = resource.data,
    totals = report?.days.reduce(
      (sum, day) => ({
        total: sum.total + day.total,
        cash: sum.cash + day.cash,
        pix: sum.pix + day.pix,
        card: sum.card + day.card,
      }),
      { total: 0, cash: 0, pix: 0, card: 0 },
    ) ?? { total: 0, cash: 0, pix: 0, card: 0 };
  async function prepare() {
    setBusy(true);
    setError('');
    try {
      const current = await shopService.state();
      if (!current.canClose) throw Error('O movimento anterior já foi encerrado.');
      setClosing(await shopService.report(current.day));
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function close() {
    if (!closing) return;
    setBusy(true);
    setError('');
    try {
      await shopService.closeDay({
        day: closing.period,
        last: closing.payments.reduce((id, p) => Math.max(id, p.id), 0),
      });
      setClosing(null);
      await state.refresh(true);
      await resource.refresh(true);
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader title="Relatórios">
        {state.data?.canClose ? (
          <button className="btn secondary" onClick={() => void prepare()} disabled={busy}>
            Finalizar dia
          </button>
        ) : null}
      </PageHeader>
      <div className="report-controls">
        <div className="segment">
          <button
            className={mode === 'date' ? 'on' : ''}
            onClick={() => {
              setMode('date');
            }}
          >
            Por período
          </button>
          <button
            className={mode === 'month' ? 'on' : ''}
            onClick={() => {
              setMode('month');
            }}
          >
            Por mês
          </button>
        </div>
        {mode === 'date' ? (
          <fieldset className="report-period-range">
            <legend>Período de movimento</legend>
            <div className="period-range-fields">
              <PeriodField mode="date" label="De" value={activeFrom} max={today} onChange={setFrom}
                calendarLabel="Selecionar data inicial no calendário" />
              <PeriodField mode="date" label="Até" value={activeTo} max={today} onChange={setTo}
                calendarLabel="Selecionar data final no calendário" />
            </div>
          </fieldset>
        ) : (
          <PeriodField mode="month" value={activeMonth} max={today.slice(0, 7)} onChange={setMonth} />
        )}
      </div>
      <ErrorMessage message={rangeError} />
      <ResourceStatus
        loading={state.loading || resource.loading}
        error={resource.error || state.error}
        retry={() => {
          void state.refresh();
          void resource.refresh();
        }}
      />
      {!closing ? <ErrorMessage message={error} /> : null}
      {report ? (
        <>
          <div className="metrics">
            {(
              [
                ['total', 'Total recebido'],
                ['cash', 'Dinheiro'],
                ['pix', 'Pix'],
                ['card', 'Cartão'],
              ] as const
            ).map(([key, label]) => (
              <div className="metric" key={key}>
                <small>{label}</small>
                <strong>{money(totals[key])}</strong>
              </div>
            ))}
          </div>
          {mode === 'month' || activeFrom !== activeTo ? (
            <section className="box report-days">
              <div className="box-top">
                <h2>Movimento por dia</h2>
              </div>
              {report.days.map((day) => (
                <button
                  className="report-row"
                  key={day.day}
                  onClick={() => {
                    setMode('date');
                    setFrom(day.day);
                    setTo(day.day);
                  }}
                >
                  <strong>{dateLabel(day.day)}</strong>
                  <b>{money(day.total)}</b>
                </button>
              ))}
            </section>
          ) : (
            report.days.map((day) => (
              <p key={day.day} className="movement">
                {day.closed
                  ? 'Encerrado ' +
                    (day.mode === 'manual' ? 'por ' + day.operator : 'automaticamente') +
                    ' em ' +
                    time(day.closed)
                  : 'Movimento aberto · fechamento automático à 1h'}
              </p>
            ))
          )}
          <section className="box">
            <div className="box-top">
              <div className="segment">
                <button className={tab === 'orders' ? 'on' : ''} onClick={() => setTab('orders')}>
                  Pedidos finalizados
                </button>
                <button className={tab === 'payments' ? 'on' : ''} onClick={() => setTab('payments')}>
                  Recebimentos
                </button>
              </div>
            </div>
            {tab === 'orders' ? (
              report.orders.length ? (
                report.orders.map((order) => (
                  <Link className="report-row" key={order.id} to={'/pedidos/' + order.id}>
                    <div>
                      <strong>{order.customer}</strong>
                      <small>
                        #{order.id} · {order.creator_name}
                      </small>
                    </div>
                    <b>{money(order.total)}</b>
                  </Link>
                ))
              ) : (
                <Empty title="Nenhum pedido finalizado" />
              )
            ) : report.payments.length ? (
              report.payments.map((payment) => (
                <Link className="report-row" key={payment.id} to={'/pedidos/' + payment.order_id}>
                  <div>
                    <strong>
                      {payment.customer} · {payment.method}
                    </strong>
                    <small>
                      {time(payment.at)} · {payment.operator}
                      {payment.amount < 0 ? ' · Estorno' : ''}
                    </small>
                  </div>
                  <b>{money(payment.amount)}</b>
                </Link>
              ))
            ) : (
              <Empty title="Nenhum recebimento" />
            )}
          </section>
        </>
      ) : null}
      {closing ? (
        <Modal
          title="Finalizar dia de movimento"
          onClose={() => {
            if (!busy) setClosing(null);
          }}
        >
          <div className="dialog-body">
            <p>Confira os valores de {dateLabel(closing.period)}.</p>
            <div className="close-values">
              {closing.days.map((day) => (
                <div key={day.day}>
                  <span>Total recebido</span>
                  <b>{money(day.total)}</b>
                </div>
              ))}
            </div>
            {closing.days.map((day) => (
              <div key={day.day}>
                <p>Dinheiro: {money(day.cash)}</p>
                <p>Pix: {money(day.pix)}</p>
                <p>Cartão: {money(day.card)}</p>
              </div>
            ))}
            <p className="hint">
              Pedidos com saldo seguem abertos. Novos pagamentos entram no movimento seguinte.
            </p>
            <ErrorMessage message={error} />
          </div>
          <footer className="dialog-foot">
            <button className="btn secondary" disabled={busy} onClick={() => setClosing(null)}>
              Voltar
            </button>
            <button className="btn primary" disabled={busy} onClick={() => void close()}>
              Confirmar fechamento
            </button>
          </footer>
        </Modal>
      ) : null}
    </>
  );
}
