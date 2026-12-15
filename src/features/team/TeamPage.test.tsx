import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { TeamPage } from './TeamPage';
import { clearMutationKeys } from '../../services/http';
const admin = { id: 1, name: 'Gerência', login: 'admin', role: 'admin' };
const employee = { id: 2, name: 'Maria', login: 'maria', role: 'staff' };
const response = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });
it('pede confirmação, permite cancelar e remove apenas funcionário após sucesso da API', async () => {
  clearMutationKeys();
  const user = userEvent.setup();
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(response([admin, employee]))
    .mockResolvedValueOnce(response({}))
    .mockResolvedValueOnce(response([admin]));
  vi.stubGlobal('fetch', fetchMock);
  render(<TeamPage />);
  const remove = await screen.findByRole('button', { name: 'Remover Maria' });
  expect(screen.queryByRole('button', { name: 'Remover Gerência' })).not.toBeInTheDocument();
  await user.click(remove);
  expect(screen.getByRole('dialog', { name: 'Remover funcionário' })).toBeVisible();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await user.click(remove);
  await user.click(screen.getByRole('button', { name: 'Confirmar remoção' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Remover Maria' })).not.toBeInTheDocument());
  expect(screen.getByText('Gerência')).toBeVisible();
  expect(screen.getByRole('status')).toHaveTextContent('Maria não faz mais parte da equipe.');
  expect(fetchMock).toHaveBeenCalledWith('/api/staff/2', expect.objectContaining({
    method: 'DELETE', body: '{}',
    headers: expect.objectContaining({ 'Idempotency-Key': expect.any(String) }),
  }));
});
it('mostra erro e mantém confirmação disponível para tentar novamente', async () => {
  clearMutationKeys();
  const user = userEvent.setup();
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(response([admin, employee]))
    .mockResolvedValueOnce(response({ error: 'Não foi possível remover.' }, 500))
    .mockResolvedValueOnce(response({}))
    .mockResolvedValueOnce(response([admin]));
  vi.stubGlobal('fetch', fetchMock);
  render(<TeamPage />);
  await user.click(await screen.findByRole('button', { name: 'Remover Maria' }));
  await user.click(screen.getByRole('button', { name: 'Confirmar remoção' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível remover.');
  expect(screen.getByRole('dialog')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Confirmar remoção' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(fetchMock.mock.calls[1][1].headers['Idempotency-Key'])
    .toBe(fetchMock.mock.calls[2][1].headers['Idempotency-Key']);
});
