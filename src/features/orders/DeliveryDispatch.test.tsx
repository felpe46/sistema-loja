import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { OrdersPage } from './OrdersPage';
import { App } from '../../app/App';
import { clearMutationKeys } from '../../services/http';

const message = 'Olá, Ana! Seu pedido #7 já foi despachado.';
const whatsapp_url = 'https://wa.me/5582999999999?text=' + encodeURIComponent(message);
const delivery = { id: 7, customer: 'Ana', order_type: 'delivery', delivery_phone: '82999999999',
  delivery_address: 'Rua A', delivery_number: '10', delivery_complement: 'Casa azul', delivery_neighborhood: 'Centro',
  delivery_fee: 400, opened: 1797696000000, creator_name: 'Felipe', status: 'open', version: 0,
  total: 1400, paid: 0, balance: 0, lines: [], payments: [], changes: [] };
const dispatchedOrder = { ...delivery, id: 6, customer: 'Bruno', status: 'closed', version: 1, dispatched_at: 1797697000000 };
function setup(fail = false, route = '/pedidos') {
  clearMutationKeys();
  let dispatched = false;
  const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
    if (url.startsWith('/api/orders/board')) return Response.json({
      revision: dispatched ? 'depois' : 'antes',
      orders: [...(dispatched ? [] : [delivery]), { ...delivery, id: 8, customer: 'Cliente do salão', order_type: 'local' }],
      dispatched: [...(dispatched ? [{ ...delivery, dispatched_at: 1797698000000 }] : []), dispatchedOrder],
    });
    if (url === '/api/orders/7/dispatch') {
      if (options?.method === 'POST') {
        if (fail) return Response.json({ error: 'O pedido mudou. Confira os dados novamente.' }, { status: 409 });
        dispatched = true;
        return Response.json({ id: 7, status: 'closed', message, whatsapp_url });
      }
    }
    throw Error('Consulta inesperada: ' + url);
  });
  vi.stubGlobal('fetch', fetchMock);
  render(<MemoryRouter initialEntries={[route]}><OrdersPage /></MemoryRouter>);
  return fetchMock;
}

class TestStream extends EventTarget {
  static instances: TestStream[] = [];
  onmessage?: (event: MessageEvent) => void;
  onerror?: () => void;
  close = vi.fn();
  constructor(readonly url: string) {
    super();
    TestStream.instances.push(this);
  }
  send(data: string) {
    this.onmessage?.(new MessageEvent('message', { data }));
  }
}

it('SSE só consulta quando a revisão muda e volta a sincronizar após queda e reconexão', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('EventSource', TestStream);
  TestStream.instances = [];
  try {
    const fetchMock = setup();
    const [stream] = TestStream.instances;
    expect(stream.url).toBe('/api/orders/events');
    await act(async () => stream.send('antes'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    for (let cycle = 0; cycle < 4; cycle++) {
      await act(() => vi.advanceTimersByTimeAsync(15000));
      await act(async () => stream.send('antes'));
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => stream.send('mudou'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await act(async () => stream.onerror?.());
    expect(stream.close).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(fetchMock).toHaveBeenCalledTimes(4);
    await act(() => vi.advanceTimersByTimeAsync(5000));
    const resumed = TestStream.instances[1];
    await act(async () => resumed.send('mudou'));
    const calls = fetchMock.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(15000));
    expect(fetchMock).toHaveBeenCalledTimes(calls);
    await act(() => vi.advanceTimersByTimeAsync(20000));
    expect(resumed.close).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(calls + 1);
  } finally {
    vi.useRealTimers();
  }
});

it('SSE retenta leitura com falha mesmo sem receber outra mudança de pedido', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('EventSource', TestStream);
  TestStream.instances = [];
  try {
    const fetchMock = setup();
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    await act(async () => TestStream.instances[0].send('inicio'));
    expect(screen.getByRole('alert')).toHaveTextContent('Sem conexão');
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(screen.getByRole('article')).toHaveTextContent('Ana');
  } finally {
    vi.useRealTimers();
  }
});

it('sem SSE consulta uma vez por ciclo, pausa em segundo plano e reflete o despacho de outro atendente', async () => {
  vi.useFakeTimers();
  try {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const fetchMock = setup();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockResolvedValueOnce(Response.json({ unchanged: true }));
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(screen.getByRole('article')).toHaveTextContent('Ana');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fetchMock.mockResolvedValueOnce(Response.json({ revision: 'nova', orders: [], dispatched: [dispatchedOrder] }));
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    hidden.mockReturnValue(true);
    await act(() => vi.advanceTimersByTimeAsync(15000));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    hidden.mockReturnValue(false);
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(fetchMock).toHaveBeenLastCalledWith('/api/orders/board?since=nova', expect.anything());
    expect(screen.getByRole('article')).toHaveTextContent('Ana');
  } finally {
    vi.useRealTimers();
  }
});

it('aguarda a consulta lenta e recupera a lista após falha temporária de rede', async () => {
  vi.useFakeTimers();
  try {
    const fetchMock = setup();
    await act(() => vi.advanceTimersByTimeAsync(0));
    let fail!: (error: Error) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((_, reject) => { fail = reject; }));
    await act(() => vi.advanceTimersByTimeAsync(10000));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await act(async () => { fail(new Error('offline')); });
    expect(screen.getByRole('alert')).toHaveTextContent('Sem conexão');
    expect(screen.getByRole('article')).toHaveTextContent('Ana');
    fetchMock.mockResolvedValueOnce(Response.json({ unchanged: true }));
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('article')).toHaveTextContent('Ana');
  } finally {
    vi.useRealTimers();
  }
});

it('separa pedidos feitos dos despachados sem abrir nem oferecer o WhatsApp', async () => {
  const user = userEvent.setup(), open = vi.spyOn(window, 'open').mockReturnValue(null);
  const fetchMock = setup(false, '/pedidos');
  expect(await screen.findByRole('heading', { name: 'Ana' })).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Cliente do salão' })).not.toBeInTheDocument();
  const deliveryTab = screen.getByRole('tab', { name: 'Delivery 1' });
  const pickupTab = screen.getByRole('tab', { name: 'Retirada 1' });
  expect(deliveryTab).toHaveAttribute('aria-selected', 'true');
  expect(deliveryTab.compareDocumentPosition(pickupTab) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await user.click(pickupTab);
  expect(screen.getByRole('heading', { name: 'Cliente do salão' })).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Ana' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Novo pedido/ })).toHaveAttribute('href', '/pedidos/novo?tipo=local');
  await user.keyboard('[ArrowLeft]');
  expect(deliveryTab).toHaveAttribute('aria-selected', 'true');
  expect(deliveryTab).toHaveFocus();
  expect(screen.getByRole('tabpanel', { name: 'Delivery 1' })).toBeVisible();
  const made = screen.getByRole('heading', { name: 'Pedidos feitos' });
  const dispatched = screen.getByRole('heading', { name: 'Pedidos despachados' });
  expect(made.compareDocumentPosition(dispatched) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(await within(screen.getByRole('region', { name: 'Pedidos despachados' })).findByRole('heading', { name: 'Bruno' })).toBeVisible();
  expect(screen.getByRole('link', { name: /Novo pedido/ })).toHaveAttribute('href', '/pedidos/novo?tipo=delivery');
  await user.keyboard('[End]');
  expect(screen.getByRole('tab', { name: /Salão/ })).toHaveAttribute('aria-selected', 'true');
  await user.keyboard('[Home]');
  expect(deliveryTab).toHaveAttribute('aria-selected', 'true');
  await user.type(screen.getByRole('textbox', { name: 'Buscar cliente pelo nome' }), 'ana');
  expect(screen.queryByRole('heading', { name: 'Bruno' })).not.toBeInTheDocument();
  const card = await screen.findByRole('article');
  expect(within(card).getByText('Rua A, 10')).toBeVisible();
  expect(within(card).getByText('Casa azul · Centro')).toBeVisible();
  expect(within(card).getByText('Total do pedido')).toBeVisible();
  expect(screen.queryByText('Saldo a receber')).not.toBeInTheDocument();
  await user.click(within(card).getByRole('button', { name: 'Despachar pedido' }));
  const dialog = await screen.findByRole('dialog', { name: 'Despachar pedido' });
  expect(within(dialog).getByText(/Nenhuma mensagem será enviada/)).toBeVisible();
  expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
  await user.click(within(dialog).getByRole('button', { name: 'Confirmar despacho' }));
  expect(await screen.findByText('Pedido #7 movido para Pedidos despachados.')).toBeVisible();
  expect(within(screen.getByRole('region', { name: 'Pedidos despachados' })).getByRole('heading', { name: 'Ana' })).toBeVisible();
  expect(screen.queryByRole('article')).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /WhatsApp/ })).not.toBeInTheDocument();
  expect(open).not.toHaveBeenCalled();
  expect(fetchMock.mock.calls.some(([url, options]) => url === '/api/orders/7/dispatch' && options?.method !== 'POST')).toBe(false);
  expect(fetchMock).toHaveBeenCalledWith('/api/orders/7/dispatch', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ version: 0 }),
  }));
  expect(fetchMock).toHaveBeenCalledWith('/api/orders/board?since=antes', expect.anything());
});

it('mantém o pedido aberto e informa conflito quando o despacho falha', async () => {
  const user = userEvent.setup(), open = vi.spyOn(window, 'open');
  setup(true);
  await user.click(await screen.findByRole('button', { name: 'Despachar pedido' }));
  const dialog = screen.getByRole('dialog', { name: 'Despachar pedido' });
  await user.click(within(dialog).getByRole('button', { name: 'Confirmar despacho' }));
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('O pedido mudou');
  expect(screen.getByRole('article')).toBeVisible();
  expect(open).not.toHaveBeenCalled();
});

it('detalhe do delivery usa despacho e valor total', async () => {
  clearMutationKeys(); window.history.replaceState({}, '', '/pedidos/7');
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/session') return Response.json({ user: { id: 1, name: 'Felipe', role: 'admin', mfa_enabled: true }, setup: false });
    if (url === '/api/orders/7') return Response.json(delivery);
    throw Error('Consulta inesperada');
  }));
  render(<App />);
  expect(await screen.findByRole('button', { name: 'Despachar pedido' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Registrar pagamento' })).not.toBeInTheDocument();
  expect(screen.queryByText('Saldo a receber')).not.toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Pagamentos' })).not.toBeInTheDocument();
  expect(screen.getByText('Endereço de entrega')).toBeVisible();
});

it('detalhe do pedido despachado não oferece link de WhatsApp', async () => {
  clearMutationKeys(); window.history.replaceState({}, '', '/pedidos/7');
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/session') return Response.json({ user: { id: 2, name: 'Maria', role: 'staff' }, setup: false });
    if (url === '/api/orders/7') return Response.json({ ...delivery, status: 'closed', dispatched_at: 1797698000000, dispatch_whatsapp_url: whatsapp_url });
    throw Error('Consulta inesperada');
  }));
  render(<App />);
  expect(await screen.findByText(/Despachado em/)).toBeVisible();
  expect(screen.queryByRole('link', { name: /WhatsApp/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Despachar pedido' })).not.toBeInTheDocument();
});

it('permite definir o troco de delivery em dinheiro já aberto e mostra na comanda', async () => {
  clearMutationKeys(); window.history.replaceState({}, '', '/pedidos/7');
  let order = { ...delivery, delivery_payment_method: 'Dinheiro', delivery_change: 0 };
  const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
    if (url === '/api/session') return Response.json({ user: { id: 2, name: 'Maria', role: 'staff' }, setup: false });
    if (url === '/api/orders/7') return Response.json(order);
    if (url === '/api/orders/7/change' && options?.method === 'PATCH') {
      order = { ...order, delivery_change: 500, version: 1 };
      return Response.json({ id: 7, status: 'open' });
    }
    throw Error('Consulta inesperada: ' + url);
  });
  vi.stubGlobal('fetch', fetchMock);
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole('button', { name: 'Adicionar troco' }));
  const dialog = screen.getByRole('dialog', { name: 'Definir troco' });
  await user.clear(within(dialog).getByLabelText('Troco (R$)'));
  await user.type(within(dialog).getByLabelText('Troco (R$)'), '5,00');
  await user.click(within(dialog).getByRole('button', { name: 'Confirmar' }));
  expect(await screen.findByRole('button', { name: 'Alterar troco' })).toBeVisible();
  expect(fetchMock).toHaveBeenCalledWith('/api/orders/7/change', expect.objectContaining({
    method: 'PATCH', body: JSON.stringify({ version: 0, delivery_change: 500 }),
  }));
  await user.click(screen.getByRole('button', { name: 'Imprimir comanda' }));
  const receipt = screen.getByRole('article', { name: 'Comanda do pedido #7' });
  expect(within(receipt).getByText('TROCO:').parentElement).toHaveTextContent('5,00');
});
