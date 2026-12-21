import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { OrdersPage } from './OrdersPage';
import { OrderEditor } from './OrderEditor';
import { clearMutationKeys } from '../../services/http';

it('cria delivery e imprime logo após salvar sem abrir os detalhes nem duplicar o pedido', async () => {
  clearMutationKeys();
  const print = vi.spyOn(window, 'print').mockImplementation(() => {});
  let printAttempts = 0;
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === '/api/orders/board') return Response.json({ revision: 'inicio', orders: [], dispatched: [] });
    if (url === '/api/state') return Response.json({ products: [
      { id: 1, name: 'Suco', category: 'Bebidas', price: 1000 },
      { id: 2, name: 'Sanduíche', category: 'Lanches', price: 2000 },
    ], orders: [] });
    if (url === '/api/delivery-locations') return Response.json({
      neighborhoods: [{ id: 1, name: 'Centro', delivery_fee: 500 }], streets: [{ id: 2, neighborhood_id: 1, name: 'Rua A' }],
    });
    if (url.startsWith('/api/delivery-customer?')) return Response.json({ customer: null });
    if (url === '/api/orders') return Response.json({ id: 3 });
    if (url === '/api/orders/3') {
      if (++printAttempts === 1) return Response.json({ error: 'Falha temporária ao carregar a comanda.' }, { status: 503 });
      return Response.json({ id: 3, customer: 'Ana', creator_name: 'Maria', opened: 1797696000000,
        order_type: 'delivery', delivery_payment_method: 'Dinheiro', delivery_change: 500,
        status: 'open', delivery_phone: '82999999999', delivery_address: 'Rua não cadastrada',
        delivery_number: '10', delivery_complement: 'Casa azul', delivery_neighborhood: 'Centro',
        delivery_fee: 500, total: 3500, paid: 0, balance: 0,
        lines: [{ id: 1, name: 'Suco', qty: 1, price: 1000, notes: '' },
          { id: 2, name: 'Sanduíche', qty: 1, price: 2000, notes: '' }], payments: [], changes: [] });
    }
    throw Error('Rota inesperada: ' + url);
  });
  vi.stubGlobal('fetch', fetchMock);
  const user = userEvent.setup();
  render(<MemoryRouter initialEntries={['/pedidos?tipo=delivery']}>
    <Routes>
      <Route path="/pedidos" element={<OrdersPage />} />
      <Route path="/pedidos/novo" element={<OrderEditor />} />
      <Route path="/pedidos/:id" element={<p>Pedido aberto</p>} />
    </Routes>
  </MemoryRouter>);
  await user.click(await screen.findByRole('link', { name: /Novo pedido/ }));
  await user.click(await screen.findByRole('button', { name: 'Adicionar Suco' }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Salvar item' }));
  await user.click(screen.getByRole('button', { name: 'Continuar' }));
  expect(screen.getByLabelText(/Entregar no endereço/)).toBeChecked();
  await user.type(screen.getByLabelText('Nome do cliente'), 'Ana');
  await user.type(screen.getByLabelText('Telefone'), '82999999999');
  await user.selectOptions(screen.getByLabelText('Bairro'), '1');
  expect(screen.getByText(/Taxa de entrega:/)).toHaveTextContent('5,00');
  expect(screen.getByText(/1 ·/)).toHaveTextContent('15,00');
  await user.type(screen.getByLabelText('Endereço'), 'Rua não cadastrada');
  await user.type(screen.getByLabelText('Número'), '10');
  await user.type(screen.getByLabelText('Complemento (opcional)'), 'Casa azul');
  await user.click(screen.getByRole('button', { name: 'Abrir pedido' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Selecione a forma de pagamento do delivery.');
  expect(fetchMock.mock.calls.filter(([input]) => input === '/api/orders')).toHaveLength(0);
  await user.selectOptions(screen.getByLabelText('Forma de pagamento'), 'Dinheiro');
  await user.type(screen.getByLabelText('Troco (R$)'), '5,00');
  await user.click(screen.getByRole('button', { name: 'Voltar aos produtos' }));
  await user.click(screen.getByRole('button', { name: 'Adicionar Sanduíche' }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Salvar item' }));
  expect(screen.getByText('1 × Suco')).toBeVisible();
  expect(screen.getByText('1 × Sanduíche')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Continuar' }));
  expect(screen.getByLabelText(/Entregar no endereço/)).toBeChecked();
  expect(screen.getByLabelText('Nome do cliente')).toHaveValue('Ana');
  expect(screen.getByLabelText('Telefone')).toHaveValue('82999999999');
  expect(screen.getByLabelText('Bairro')).toHaveValue('1');
  expect(screen.getByLabelText('Forma de pagamento')).toHaveValue('Dinheiro');
  expect(screen.getByLabelText('Troco (R$)')).toHaveValue('5,00');
  expect(screen.getByLabelText('Endereço')).toHaveValue('Rua não cadastrada');
  expect(screen.getByLabelText('Número')).toHaveValue('10');
  expect(screen.getByLabelText('Complemento (opcional)')).toHaveValue('Casa azul');
  expect(screen.getByText(/2 ·/)).toHaveTextContent('35,00');
  await user.click(screen.getByRole('button', { name: /^Voltar$/ }));
  await user.click(screen.getByRole('button', { name: 'Continuar' }));
  expect(screen.getByLabelText('Endereço')).toHaveValue('Rua não cadastrada');
  expect(screen.getByLabelText('Complemento (opcional)')).toHaveValue('Casa azul');
  await user.click(screen.getByRole('button', { name: 'Abrir pedido' }));
  expect(await screen.findByRole('heading', { name: 'Pedido criado' })).toBeVisible();
  expect(screen.queryByText('Pedido aberto')).not.toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('Pedido #3 de Ana criado com sucesso.');
  expect(screen.queryByRole('button', { name: 'Abrir pedido' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Imprimir comanda' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Falha temporária ao carregar a comanda.');
  await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
  const receipt = await screen.findByRole('article', { name: 'Comanda do pedido #3' });
  expect(within(receipt).getByText('Rua não cadastrada, 10', { exact: false })).toBeVisible();
  expect(within(receipt).getByText(/35,00/)).toBeVisible();
  expect(within(receipt).getByRole('region', { name: 'Pagamento da comanda' })).toHaveTextContent('DINHEIRO');
  expect(within(receipt).getByText('TROCO:').compareDocumentPosition(within(receipt).getByText('TOTAL:')) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  expect(within(receipt).getByText('TROCO:').parentElement).toHaveTextContent('5,00');
  await user.click(screen.getByRole('button', { name: 'Imprimir' }));
  expect(print).toHaveBeenCalledOnce();
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Voltar' }));
  expect(screen.getByRole('heading', { name: 'Pedido criado' })).toBeVisible();
  expect(fetchMock.mock.calls.filter(([input]) => input === '/api/orders')).toHaveLength(1);
  expect(screen.getByRole('link', { name: 'Voltar aos pedidos' })).toHaveAttribute('href', '/pedidos?tipo=delivery');
  expect(fetchMock).toHaveBeenCalledWith('/api/orders', expect.objectContaining({
    body: expect.stringContaining('"delivery_address":"Rua não cadastrada"'),
  }));
  expect(fetchMock).toHaveBeenCalledWith('/api/orders', expect.objectContaining({
    body: expect.stringContaining('"delivery_fee":500'),
  }));
  expect(fetchMock).toHaveBeenCalledWith('/api/orders', expect.objectContaining({
    body: expect.stringContaining('"delivery_complement":"Casa azul"'),
  }));
  expect(fetchMock).toHaveBeenCalledWith('/api/orders', expect.objectContaining({ body: expect.stringContaining('"delivery_payment_method":"Dinheiro"') }));
  expect(fetchMock).toHaveBeenCalledWith('/api/orders', expect.objectContaining({ body: expect.stringContaining('"delivery_change":500') }));
});

it('identifica delivery pelo telefone e reserva aviso de nome repetido à retirada', async () => {
  clearMutationKeys();
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const orders = [
      { id: 6, customer: 'Ana', order_type: 'local', balance: 2300 },
      { id: 7, customer: 'Ana', order_type: 'delivery', balance: 1500 },
    ];
    if (url === '/api/orders/board') return Response.json({ revision: 'inicio', orders, dispatched: [] });
    if (url === '/api/state') return Response.json({
      products: [{ id: 1, name: 'Suco', category: 'Bebidas', price: 1000 }],
      orders,
    });
    if (url === '/api/delivery-locations') return Response.json({
      neighborhoods: [{ id: 1, name: 'Centro', delivery_fee: 500 }], streets: [],
    });
    if (url.startsWith('/api/delivery-customer?')) return Response.json({ customer: {
      phone: '82999999999', name: 'Ana', neighborhood_id: 1, neighborhood: 'Centro',
      address: 'Rua A', number: '10', complement: 'Casa azul',
    } });
    throw Error('Rota inesperada: ' + url);
  });
  vi.stubGlobal('fetch', fetchMock);
  const user = userEvent.setup();
  render(<MemoryRouter initialEntries={['/pedidos']}>
    <Routes><Route path="/pedidos" element={<OrdersPage />} /><Route path="/pedidos/novo" element={<OrderEditor />} /></Routes>
  </MemoryRouter>);
  expect(await screen.findByRole('tab', { name: 'Delivery 1' })).toHaveAttribute('aria-selected', 'true');
  await user.click(screen.getByRole('tab', { name: 'Retirada 1' }));
  await user.click(await screen.findByRole('link', { name: /Novo pedido/ }));
  await user.click(await screen.findByRole('button', { name: 'Adicionar Suco' }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Salvar item' }));
  await user.click(screen.getByRole('button', { name: 'Continuar' }));
  expect(screen.getByLabelText(/Retirada/)).toBeChecked();
  expect(screen.queryByLabelText('Forma de pagamento')).not.toBeInTheDocument();
  await user.type(screen.getByLabelText('Nome do cliente'), 'Ana');
  expect(screen.getByText('Pedidos já abertos')).toBeVisible();
  expect(screen.getByRole('link', { name: /Ana · #6/ })).toBeVisible();
  expect(screen.queryByRole('link', { name: /Ana · #7/ })).not.toBeInTheDocument();
  await user.click(screen.getByLabelText(/Entregar no endereço/));
  expect(screen.queryByText('Pedidos já abertos')).not.toBeInTheDocument();
  await user.type(screen.getByLabelText('Telefone'), '(82) 99999-9999');
  await user.tab();
  expect(await screen.findByText(/Endereço encontrado pelo telefone/)).toBeVisible();
  expect(screen.getByLabelText('Nome do cliente')).toHaveValue('Ana');
  expect(screen.getByLabelText('Bairro')).toHaveValue('1');
  expect(screen.getByLabelText('Endereço')).toHaveValue('Rua A');
  expect(screen.getByLabelText('Número')).toHaveValue('10');
  expect(screen.getByLabelText('Complemento (opcional)')).toHaveValue('Casa azul');
  expect(fetchMock).toHaveBeenCalledWith('/api/delivery-customer?phone=82999999999', expect.anything());
});
