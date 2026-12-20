import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { SettingsPage } from './SettingsPage';
import { clearMutationKeys } from '../../services/http';

it('edita a taxa do bairro em reais e envia o valor em centavos', async () => {
  clearMutationKeys();
  const fetchMock = vi.fn(async (url: RequestInfo | URL, options?: RequestInit) => {
    if (String(url) === '/api/delivery-locations') return Response.json({
      neighborhoods: [{ id: 1, name: 'Centro', delivery_fee: 500 }], streets: [],
    });
    if (String(url) === '/api/delivery-neighborhoods/1' && options?.method === 'PATCH') return Response.json({ id: 1 });
    throw Error('Rota inesperada: ' + String(url));
  });
  vi.stubGlobal('fetch', fetchMock);
  const user = userEvent.setup();
  render(<SettingsPage />);
  const row = (await screen.findByText('Centro', { selector: 'strong' })).closest('.row');
  if (!row) throw Error('Bairro não encontrado.');
  expect(row).toHaveTextContent('5,00');
  await user.click(within(row as HTMLElement).getByRole('button', { name: 'Editar' }));
  const fee = screen.getByLabelText('Taxa de entrega (R$)');
  expect(fee).toHaveValue('5,00');
  await user.clear(fee);
  await user.type(fee, '7,50');
  await user.click(screen.getByRole('button', { name: 'Salvar bairro' }));
  expect(fetchMock).toHaveBeenCalledWith('/api/delivery-neighborhoods/1', expect.objectContaining({
    body: JSON.stringify({ name: 'Centro', delivery_fee: 750 }),
  }));
});

it('oculta a opção de WhatsApp enquanto o envio está desativado', async () => {
  clearMutationKeys();
  const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
    if (String(url) === '/api/delivery-locations') return Response.json({ neighborhoods: [], streets: [] });
    throw Error('Rota inesperada');
  });
  vi.stubGlobal('fetch', fetchMock);
  render(<SettingsPage />);
  expect(await screen.findByRole('heading', { name: 'Bairros de entrega' })).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'WhatsApp do delivery' })).not.toBeInTheDocument();
  expect(fetchMock.mock.calls.some(([url]) => String(url) === '/api/delivery-settings')).toBe(false);
});
