import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { ReportsPage } from './ReportsPage';
function reports() {
  const fetchMock = vi.fn(async (url: string) => new Response(JSON.stringify(
    url === '/api/state'
      ? { day: '2026-12-14', today: '2026-12-14', canClose: false }
      : { period: url.split('=')[1], days: [], orders: [], payments: [] },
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
  await waitFor(() => expect(screen.queryByText('Total recebido')).not.toBeInTheDocument());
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
