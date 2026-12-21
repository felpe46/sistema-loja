import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { SessionProvider } from '../auth/session';
import { OrderDetailPage } from './OrderDetailPage';

it.each(['local', 'delivery'])('abre a comanda de %s com os dados do pedido e chama a impressão', async (type) => {
  const user = userEvent.setup(), print = vi.spyOn(window, 'print').mockImplementation(() => {});
  const order = {
    id: 7, order_number: 2, customer: 'Ana', creator_name: 'Felipe', opened: 1797696000000, status: 'open', version: 0,
    order_type: type, delivery_payment_method: 'Pix', delivery_phone: '82999999999', delivery_address: 'Rua A', delivery_number: '10',
    delivery_complement: 'Casa azul', delivery_neighborhood: 'Centro', delivery_fee: type === 'delivery' ? 400 : 0,
    total: type === 'delivery' ? 2400 : 2000, paid: 500, balance: type === 'delivery' ? 0 : 1500,
    lines: [{ id: 1, name: 'Suco', qty: 2, price: 1000, notes: 'Sem gelo' }], payments: [], changes: [],
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/session') return Response.json({ user: { id: 2, name: 'Maria', role: 'staff' }, setup: false });
    if (url === '/api/orders/7') return Response.json(order);
    throw Error('Consulta inesperada: ' + url);
  }));
  render(<MemoryRouter initialEntries={['/pedidos/7']}><SessionProvider><Routes>
    <Route path="/pedidos/:id" element={<OrderDetailPage />} />
  </Routes></SessionProvider></MemoryRouter>);
  await user.click(await screen.findByRole('button', { name: 'Imprimir comanda' }));
  const dialog = screen.getByRole('dialog', { name: 'Imprimir comanda' });
  const receipt = within(dialog).getByRole('article', { name: 'Comanda do pedido #2' });
  expect(within(receipt).getByRole('heading', { name: 'PEDIDO' })).toBeVisible();
  expect(within(receipt).getByLabelText('Número do pedido #2')).toHaveTextContent('2');
  expect(within(receipt).getByText('Ana', { exact: false })).toBeVisible();
  expect(within(receipt).getByText(/Mac Burguer do/)).toBeVisible();
  expect(within(receipt).getByText('SUBTOTAL:')).toBeVisible();
  const items = within(receipt).getByRole('region', { name: 'Itens da comanda' });
  expect(items.compareDocumentPosition(within(receipt).getByText('Ana', { exact: false })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(receipt).getByText('2x Suco')).toBeVisible();
  expect(within(receipt).getByText('Obs.: Sem gelo')).toBeVisible();
  if (type === 'delivery') {
    expect(within(receipt).getByText('Rua A, 10', { exact: false })).toBeVisible();
    expect(within(receipt).getByText('Casa azul')).toBeVisible();
    expect(within(receipt).getByText('Bairro Centro')).toBeVisible();
    expect(within(receipt).getByRole('region', { name: 'Pagamento da comanda' })).toHaveTextContent('PIX');
    expect(within(receipt).getByText('ENTREGA:')).toBeVisible();
    expect(within(receipt).getByText(/24,00/)).toBeVisible();
    expect(within(receipt).queryByText('TROCO:')).not.toBeInTheDocument();
    expect(within(receipt).queryByText('Saldo a receber')).not.toBeInTheDocument();
  } else {
    expect(within(receipt).getByText('Saldo a receber')).toBeVisible();
    expect(within(receipt).getByText(/15,00/)).toBeVisible();
    expect(within(receipt).queryByText('ENTREGA:')).not.toBeInTheDocument();
  }
  expect(within(dialog).queryByRole('button', { name: 'Despachar pedido' })).not.toBeInTheDocument();
  await user.click(within(dialog).getByRole('button', { name: 'Imprimir' }));
  expect(print).toHaveBeenCalledOnce();
  await user.click(within(dialog).getByRole('button', { name: 'Voltar' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
