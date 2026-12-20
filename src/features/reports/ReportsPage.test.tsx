import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { ReportsPage } from './ReportsPage';
function reports() {
  const fetchMock = vi.fn(async (url: string) => new Response(JSON.stringify(
    url === '/api/state'
      ? { day: '2026-12-14', today: '2026-12-14', canClose: false }
      : { period: url.split('=')[1], days: [], orders: [], payments: [],
        sales: { total: 0, cash: 0, pix: 0, card: 0, unclassified: 0, days: [] } },
  ), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  render(<MemoryRouter><ReportsPage /></MemoryRouter>);
  return fetchMock;
}
it('consulta um intervalo brasileiro e usa o relatório diário quando De e Até são iguais', async () => {
  const fetchMock = reports(), user = userEvent.setup();
  const from = screen.getByRole('textbox', { name: 'De' }),
    to = screen.getByRole('textbox', { name: 'Até' });
  await waitFor(() => expect(from).toHaveValue('14/12/2026'));
  expect(to).toHaveValue('14/12/2026');
  await user.clear(from);
  await user.type(from, '12/12/2026');
  await user.clear(to);
  await user.type(to, '13/12/2026');
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
    '/api/reports?from=2026-12-12&to=2026-12-13', expect.anything(),
  ));
  await user.clear(to);
  await user.type(to, '12/12/2026');
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
    '/api/reports?period=2026-12-12', expect.anything(),
  ));
  fireEvent.change(screen.getByLabelText('Selecionar data inicial no calendário'), { target: { value: '2026-12-11' } });
  fireEvent.change(screen.getByLabelText('Selecionar data final no calendário'), { target: { value: '2026-12-11' } });
  expect(from).toHaveValue('11/12/2026');
  expect(to).toHaveValue('11/12/2026');
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
    '/api/reports?period=2026-12-11', expect.anything(),
  ));
  const calls = fetchMock.mock.calls.length;
  await user.clear(from);
  await user.type(from, '31/02/2026');
  await user.tab();
  expect(await screen.findByRole('alert')).toHaveTextContent('Informe uma data válida');
  expect(fetchMock).toHaveBeenCalledTimes(calls);
});
it('mantém consulta mensal e restaura as datas ao voltar para o período', async () => {
  const fetchMock = reports(), user = userEvent.setup();
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'De' })).toHaveValue('14/12/2026'));
  await user.click(screen.getByRole('button', { name: 'Por mês' }));
  const field = screen.getByRole('textbox', { name: 'Período de movimento' });
  expect(field).toHaveValue('12/2026');
  await user.clear(field);
  await user.type(field, '11/2026');
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
    '/api/reports?period=2026-11', expect.anything(),
  ));
  await user.click(screen.getByRole('button', { name: 'Por período' }));
  expect(screen.getByRole('textbox', { name: 'De' })).toHaveValue('14/12/2026');
  expect(screen.getByRole('textbox', { name: 'Até' })).toHaveValue('14/12/2026');
});
it('bloqueia intervalo invertido sem consultar a API com datas inválidas', async () => {
  const fetchMock = reports(), user = userEvent.setup();
  const from = screen.getByRole('textbox', { name: 'De' });
  await waitFor(() => expect(from).toHaveValue('14/12/2026'));
  const to = screen.getByRole('textbox', { name: 'Até' });
  await user.clear(to);
  await user.type(to, '12/12/2026');
  await user.clear(from);
  const calls = fetchMock.mock.calls.length;
  await user.type(from, '13/12/2026');
  expect(await screen.findByRole('alert')).toHaveTextContent('A data Até deve ser igual ou posterior');
  expect(fetchMock).toHaveBeenCalledTimes(calls);
  await waitFor(() => expect(screen.queryByText('Total vendido')).not.toBeInTheDocument());
});
it('impede datas e meses futuros no calendário e na digitação, mantendo hoje permitido', async () => {
  const fetchMock = reports(), user = userEvent.setup();
  const from = screen.getByRole('textbox', { name: 'De' }),
    to = screen.getByRole('textbox', { name: 'Até' }),
    calendarFrom = screen.getByLabelText('Selecionar data inicial no calendário'),
    calendarTo = screen.getByLabelText('Selecionar data final no calendário');
  await waitFor(() => expect(from).toHaveValue('14/12/2026'));
  expect(calendarFrom).toHaveAttribute('max', '2026-12-14');
  expect(calendarTo).toHaveAttribute('max', '2026-12-14');
  await user.clear(from);
  const calls = fetchMock.mock.calls.length;
  await user.type(from, '15/12/2026');
  expect(await screen.findByRole('alert')).toHaveTextContent('Não é permitido selecionar datas futuras');
  expect(fetchMock).toHaveBeenCalledTimes(calls);
  await user.clear(from);
  await user.type(from, '14/12/2026');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  fireEvent.change(calendarTo, { target: { value: '2026-12-15' } });
  expect(await screen.findByRole('alert')).toHaveTextContent('Não é permitido selecionar datas futuras');
  expect(calendarTo).toHaveValue('');
  expect(fetchMock).toHaveBeenCalledTimes(calls);
  fireEvent.change(calendarTo, { target: { value: '2026-12-14' } });
  expect(to).toHaveValue('14/12/2026');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Por mês' }));
  const month = screen.getByRole('textbox', { name: 'Período de movimento' });
  expect(screen.getByLabelText('Selecionar mês no calendário')).toHaveAttribute('max', '2026-12');
  await user.clear(month);
  const monthCalls = fetchMock.mock.calls.length;
  await user.type(month, '01/2027');
  expect(await screen.findByRole('alert')).toHaveTextContent('Não é permitido selecionar meses futuros');
  expect(fetchMock).toHaveBeenCalledTimes(monthCalls);
});

it('separa pedidos do balcão e delivery sem somar despachos ao recebido', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(
    url === '/api/state' ? { day: '2026-12-14', today: '2026-12-14', canClose: false } : {
      period: '2026-12-14', days: [{ day: '2026-12-14', total: 1000, cash: 0, pix: 1000, card: 0 }],
      sales: { total: 2400, cash: 1400, pix: 1000, card: 0, unclassified: 0,
        days: [{ day: '2026-12-14', total: 2400, cash: 1400, pix: 1000, card: 0, unclassified: 0 }] },
      orders: [
        { id: 1, customer: 'Cliente balcão', creator_name: 'Ana', order_type: 'local', total: 1000 },
        { id: 2, customer: 'Cliente delivery', creator_name: 'Beto', order_type: 'delivery', total: 1400,
          delivery_fee: 400, delivery_neighborhood: 'Centro', delivery_payment_method: 'Dinheiro',
          dispatched_at: Date.parse('2026-12-14T18:00:00-03:00') },
      ],
      payments: [{ id: 3, order_id: 1, customer: 'Cliente balcão', method: 'Pix', amount: 1000,
        at: Date.parse('2026-12-14T18:00:00-03:00'), operator: 'Ana', order_type: 'local' }],
    },
  ), { status: 200 })));
  render(<MemoryRouter><ReportsPage /></MemoryRouter>);
  expect(await screen.findByRole('heading', { name: 'Pedidos do delivery' })).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Pedidos do balcão' })).toBeVisible();
  expect(screen.getByText(/incluindo R\$\s*4,00 em taxas de entrega/)).toBeVisible();
  expect(screen.getByText(/Valores sem recebimento registrado entram em Total vendido/)).toBeVisible();
  expect(screen.getByText('Forma prevista: Dinheiro', { exact: false })).toBeVisible();
  expect(screen.getByText('Total vendido').closest('.metric')).toHaveTextContent(/R\$\s*24,00/);
  expect(screen.getByText('Dinheiro', { selector: '.metric small' }).closest('.metric')).toHaveTextContent(/R\$\s*14,00/);
  expect(screen.getByText('Pix', { selector: '.metric small' }).closest('.metric')).toHaveTextContent(/R\$\s*10,00/);
  expect(screen.getByText(/Recebido em caixa no período/)).toHaveTextContent(/R\$\s*10,00/);
  await userEvent.setup().click(screen.getByRole('button', { name: 'Recebimentos' }));
  expect(screen.getByText(/Ana · Balcão/)).toBeVisible();
  expect(screen.queryByText('Cliente delivery')).not.toBeInTheDocument();
});

it('mostra orientação em vez de tela branca quando o servidor ainda retorna o relatório antigo', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(
    url === '/api/state' ? { day: '2026-12-14', today: '2026-12-14', canClose: false }
      : { period: '2026-12-14', days: [], orders: [], payments: [] },
  ), { status: 200 })));
  render(<MemoryRouter><ReportsPage /></MemoryRouter>);
  expect(await screen.findByRole('alert')).toHaveTextContent('servidor ainda está usando a versão anterior');
  expect(screen.getByRole('heading', { name: 'Relatórios' })).toBeVisible();
  expect(screen.queryByText('Total vendido')).not.toBeInTheDocument();
});
