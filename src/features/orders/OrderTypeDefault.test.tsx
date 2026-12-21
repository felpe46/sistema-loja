import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { OrdersPage } from './OrdersPage';
import { OrderEditor } from './OrderEditor';

function setupMobile(mobile: boolean) {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: mobile })));
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === '/api/orders/board') return Response.json({ revision: 'inicio', orders: [], dispatched: [] });
    if (url === '/api/orders/print-pending') return Response.json({ configured: false, orders: [] });
    if (url === '/api/state') return Response.json({
      products: [{ id: 1, name: 'Suco', category: 'Bebidas', price: 1000 }], orders: [],
    });
    if (url === '/api/delivery-locations') return Response.json({ neighborhoods: [], streets: [] });
    throw Error('Rota inesperada: ' + url);
  }));
}

function open(route: string) {
  render(<MemoryRouter initialEntries={[route]}><Routes>
    <Route path="/pedidos" element={<OrdersPage />} />
    <Route path="/pedidos/novo" element={<OrderEditor />} />
  </Routes></MemoryRouter>);
}

async function continueToCustomer() {
  await userEvent.click(await screen.findByRole('button', { name: 'Adicionar Suco' }));
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Salvar item' }));
  await userEvent.click(screen.getByRole('button', { name: 'Continuar' }));
}

it('abre Salão por padrão no celular e permite escolher Delivery explicitamente', async () => {
  setupMobile(true);
  open('/pedidos');
  expect(screen.getByRole('tab', { name: /Salão/ })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('link', { name: /Novo pedido/ })).toHaveAttribute('href', '/pedidos/novo?tipo=salao');
  await userEvent.click(screen.getByRole('tab', { name: /Delivery/ }));
  expect(screen.getByRole('tab', { name: /Delivery/ })).toHaveAttribute('aria-selected', 'true');
  await userEvent.click(screen.getByRole('link', { name: /Novo pedido/ }));
  await continueToCustomer();
  expect(screen.getByLabelText(/Entregar no endereço/)).toBeChecked();
});

it('abre novo pedido do Salão sem parâmetro no celular', async () => {
  setupMobile(true);
  open('/pedidos/novo');
  expect(await screen.findByRole('link', { name: 'Voltar' })).toHaveAttribute('href', '/pedidos?tipo=salao');
  await continueToCustomer();
  expect(screen.getByLabelText(/Salão/)).toBeChecked();
});

it('mantém Delivery como padrão em telas maiores', () => {
  setupMobile(false);
  open('/pedidos');
  expect(screen.getByRole('tab', { name: /Delivery/ })).toHaveAttribute('aria-selected', 'true');
});
