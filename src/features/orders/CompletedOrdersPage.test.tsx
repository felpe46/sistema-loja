import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { App } from '../../app/App';
import { CompletedOrdersPage } from './CompletedOrdersPage';
const summary = {
  id: 12, customer: 'Ana', creator: 1, creator_name: 'Gerência', opened: 1797290000000,
  status: 'closed', finished: 1797291000000, finish_day: '2026-12-14',
  version: 1, total: 2500, paid: 2500, balance: 0,
};
const closed = [summary, { ...summary, id: 13, customer: 'Bruno' }];
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
it('mostra o menu do funcionário, busca comandas e abre detalhes apenas para consulta', async () => {
  const user = userEvent.setup();
  window.history.replaceState({}, '', '/pedidos-finalizados');
  const fetchMock = vi.fn(async (url: string) => {
    if (url === '/api/session') return json({
      user: { id: 2, name: 'Maria', login: 'maria', role: 'staff' }, setup: false, local: true,
    });
    if (url.startsWith('/api/orders/history?')) {
      const search = new URL(url, 'http://localhost').searchParams.get('q')?.toLowerCase().replace(/^#/, '') ?? '';
      const items = closed.filter((order) => order.customer.toLowerCase().includes(search) || String(order.id).includes(search));
      return json({ items, total: items.length, page: 1, pageSize: 50 });
    }
    if (url === '/api/orders/12') return json({ ...summary,
      lines: [{ id: 1, order_id: 12, product: 1, name: 'X-Tudo', price: 2500, qty: 1, notes: 'Sem cebola' }],
      payments: [{ id: 1, order_id: 12, user_id: 1, day: '2026-12-14', at: 1797291000000,
        method: 'Pix', amount: 2500, reversal_of: null, reason: null, operator: 'Gerência' }],
      changes: [],
    });
    throw Error('Consulta inesperada: ' + url);
  });
  vi.stubGlobal('fetch', fetchMock);
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Pedidos Finalizados' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Pedidos Finalizados' })).toHaveAttribute('aria-current', 'page');
  expect(screen.queryByRole('link', { name: 'Relatórios' })).not.toBeInTheDocument();
  const search = screen.getByRole('textbox', { name: 'Buscar pedido finalizado por nome ou número' });
  await screen.findByRole('heading', { name: 'Ana' });
  await user.type(search, 'Bruno');
  expect(await screen.findByRole('heading', { name: 'Bruno' })).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Ana' })).not.toBeInTheDocument();
  await user.clear(search);
  await user.type(search, '#12');
  expect(screen.queryByRole('heading', { name: 'Bruno' })).not.toBeInTheDocument();
  await user.click(await screen.findByRole('heading', { name: 'Ana' }));
  expect(await screen.findByText('Sem cebola')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Editar X-Tudo' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Retirar X-Tudo' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Registrar pagamento' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Excluir pedido' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Estornar' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('link', { name: 'Voltar' }));
  expect(await screen.findByRole('heading', { name: 'Pedidos Finalizados' })).toBeVisible();
  expect(fetchMock).toHaveBeenCalledWith('/api/orders/history?q=&page=1&pageSize=50', expect.anything());
});
it('permite tentar novamente após falha e informa quando não existem pedidos finalizados', async () => {
  const fetchMock = vi.fn()
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(json({ items: [], total: 0, page: 1, pageSize: 50 }));
  vi.stubGlobal('fetch', fetchMock);
  render(<MemoryRouter><CompletedOrdersPage /></MemoryRouter>);
  expect(await screen.findByRole('alert')).toHaveTextContent('Sem conexão com o servidor');
  await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
  await waitFor(() => expect(screen.getByText('Nenhum pedido finalizado')).toBeVisible());
});

it('navega entre páginas e busca no histórico completo', async () => {
  const user = userEvent.setup();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const params = new URL(url, 'http://localhost').searchParams;
    const query = params.get('q') ?? '', page = Number(params.get('page'));
    if (query) return json({ items: [{ ...summary, customer: 'Pedido antigo' }], total: 1, page: 1, pageSize: 50 });
    return json({ items: [{ ...summary, customer: page === 1 ? 'Página inicial' : 'Página seguinte' }], total: 51, page, pageSize: 50 });
  }));
  render(<MemoryRouter><CompletedOrdersPage /></MemoryRouter>);
  expect(await screen.findByRole('heading', { name: 'Página inicial' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Próxima' }));
  expect(await screen.findByRole('heading', { name: 'Página seguinte' })).toBeVisible();
  await user.type(screen.getByRole('textbox', { name: 'Buscar pedido finalizado por nome ou número' }), 'antigo');
  expect(await screen.findByRole('heading', { name: 'Pedido antigo' })).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(fetch).toHaveBeenLastCalledWith('/api/orders/history?q=antigo&page=1&pageSize=50', expect.anything());
});
