import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { TeamPage } from './TeamPage';
import { clearMutationKeys } from '../../services/http';
const admin = { id: 1, name: 'Gerência', login: 'admin', role: 'admin' };
const employee = { id: 2, name: 'Maria', login: 'maria', role: 'staff', email: 'maria@example.com' };
const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
function team({ removed = false, failRemoval = false, failReactivation = false, failInactive = false, missingEmail = false } = {}) {
  clearMutationKeys();
  let activeUsers = removed ? [admin] : [admin, employee], inactiveUsers = removed ? [{ ...employee, email: missingEmail ? '' : employee.email }] : [];
  const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
    if (url === '/api/staff?status=inactive') {
      if (failInactive) { failInactive = false; throw new TypeError('offline'); }
      return response(inactiveUsers);
    }
    if (url === '/api/staff/2' && options?.method === 'DELETE') {
      if (failRemoval) { failRemoval = false; return response({ error: 'Não foi possível remover.' }, 500); }
      activeUsers = activeUsers.filter((user) => user.id !== employee.id);
      inactiveUsers = [employee];
      return response({});
    }
    if (url === '/api/staff' && options?.method === 'POST') {
      const data = JSON.parse(String(options.body));
      if (data.reactivate) {
        if (failReactivation) { failReactivation = false; return response({ error: 'Não foi possível reativar.' }, 500); }
        activeUsers = [admin, employee]; inactiveUsers = [];
        return response({ ...employee, reactivated: true });
      }
      const created = { id: 3, name: data.name, login: data.login, role: 'staff' };
      activeUsers = [...activeUsers, created];
      return response(created);
    }
    if (url === '/api/staff/2/email' && options?.method === 'POST') {
      const { email } = JSON.parse(String(options.body));
      activeUsers = activeUsers.map((user) => user.id === employee.id ? { ...user, email } : user);
      return response({});
    }
    if (url === '/api/staff/2/password' && options?.method === 'POST') return response({});
    if (url === '/api/staff') return response(activeUsers);
    throw Error('Consulta inesperada: ' + url);
  });
  vi.stubGlobal('fetch', fetchMock);
  render(<TeamPage />);
  return fetchMock;
}
const active = () => screen.getByRole('region', { name: 'Usuários ativos' });
const inactive = () => screen.getByRole('region', { name: 'Usuários inativos' });
it('separa as listas, pede confirmação e move funcionário removido para inativos', async () => {
  const user = userEvent.setup(), fetchMock = team();
  await within(active()).findByText('Maria');
  expect(await within(inactive()).findByText('Nenhum usuário inativo')).toBeVisible();
  expect(within(active()).getByRole('button', { name: 'Cadastrar funcionário' })).toBeVisible();
  expect(within(inactive()).queryByRole('button', { name: 'Cadastrar funcionário' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Remover Gerência' })).not.toBeInTheDocument();
  await user.click(within(active()).getByRole('button', { name: 'Remover Maria' }));
  await user.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'DELETE')).toBe(false);
  await user.click(within(active()).getByRole('button', { name: 'Remover Maria' }));
  await user.click(screen.getByRole('button', { name: 'Confirmar remoção' }));
  expect(await within(inactive()).findByRole('button', { name: 'Reativar Maria' })).toBeVisible();
  await waitFor(() => expect(within(active()).queryByText('Maria')).not.toBeInTheDocument());
  expect(within(active()).getByText('Gerência')).toBeVisible();
  expect(fetchMock).toHaveBeenCalledWith('/api/staff/2', expect.objectContaining({ method: 'DELETE', body: '{}' }));
});
it('reativa pela lista de inativos com senha temporária e atualiza as duas listas', async () => {
  const user = userEvent.setup(), fetchMock = team({ removed: true });
  await user.click(await within(inactive()).findByRole('button', { name: 'Reativar Maria' }));
  const dialog = screen.getByRole('dialog', { name: 'Reativar funcionário' });
  expect(within(dialog).getByText('Maria')).toBeVisible();
  expect(within(dialog).getByText(/Usuário: maria/)).toBeVisible();
  const generated = (within(dialog).getByLabelText('Senha temporária') as HTMLInputElement).value;
  expect(generated.length).toBeGreaterThanOrEqual(15);
  expect(within(dialog).getByLabelText('Senha temporária')).toHaveAttribute('readonly');
  await user.click(within(dialog).getByRole('button', { name: 'Confirmar reativação' }));
  expect(await within(active()).findByRole('button', { name: 'Remover Maria' })).toBeVisible();
  expect(await within(inactive()).findByText('Nenhum usuário inativo')).toBeVisible();
  expect(screen.getByText('Conta de Maria reativada com sucesso.')).toBeVisible();
  expect(fetchMock).toHaveBeenCalledWith('/api/staff', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ name: 'Maria', login: 'maria', password: generated, email: 'maria@example.com', reactivate: true }),
  }));
});
it('mantém a conta inativa quando a reativação falha e permite repetir a operação com a mesma chave', async () => {
  const user = userEvent.setup(), fetchMock = team({ removed: true, failReactivation: true });
  await user.click(await within(inactive()).findByRole('button', { name: 'Reativar Maria' }));
  await user.click(screen.getByRole('button', { name: 'Confirmar reativação' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível reativar');
  expect(within(inactive()).getByText('Maria')).toBeVisible();
  expect(within(active()).queryByText('Maria')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Confirmar reativação' }));
  await screen.findByRole('dialog', { name: 'Entregar acesso temporário' });
  await user.click(screen.getByRole('button', { name: 'Concluir' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  const attempts = fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST');
  expect(new Headers(attempts[0][1]?.headers).get('Idempotency-Key'))
    .toBe(new Headers(attempts[1][1]?.headers).get('Idempotency-Key'));
});
it('cadastro cria novos funcionários e orienta a reativar logins inativos na seção própria', async () => {
  const user = userEvent.setup(), fetchMock = team({ removed: true });
  await within(inactive()).findByText('Maria');
  await user.click(within(active()).getByRole('button', { name: 'Cadastrar funcionário' }));
  const dialog = screen.getByRole('dialog', { name: 'Cadastrar funcionário' });
  await user.type(screen.getByLabelText('Nome'), 'João');
  await user.type(screen.getByLabelText('Email'), 'joao@example.com');
  await user.type(screen.getByLabelText('Usuário'), 'maria');
  const generated = (screen.getByLabelText('Senha temporária') as HTMLInputElement).value;
  await user.click(within(dialog).getByRole('button', { name: 'Cadastrar funcionário' }));
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('Use Reativar na lista de usuários inativos');
  expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
  await user.clear(screen.getByLabelText('Usuário'));
  await user.type(screen.getByLabelText('Usuário'), 'joao');
  await user.click(within(dialog).getByRole('button', { name: 'Cadastrar funcionário' }));
  expect(await within(active()).findByText('João')).toBeVisible();
  expect(within(inactive()).getByText('Maria')).toBeVisible();
  expect(fetchMock).toHaveBeenCalledWith('/api/staff', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ name: 'João', login: 'joao', password: generated, email: 'joao@example.com' }),
  }));
});
it('erro ao consultar inativos não oculta ativos e permite tentar novamente só nessa seção', async () => {
  const user = userEvent.setup(), fetchMock = team({ removed: true, failInactive: true });
  expect(await within(inactive()).findByRole('alert')).toHaveTextContent('Sem conexão com o servidor');
  expect(await within(active()).findByText('Gerência')).toBeVisible();
  expect(within(active()).getByRole('button', { name: 'Cadastrar funcionário' })).toBeEnabled();
  await user.click(within(inactive()).getByRole('button', { name: 'Tentar novamente' }));
  expect(await within(inactive()).findByRole('button', { name: 'Reativar Maria' })).toBeVisible();
  expect(fetchMock.mock.calls.filter(([url]) => url === '/api/staff')).toHaveLength(1);
});

it('redefine o acesso com senha temporária sem remover o funcionário da equipe', async () => {
  const user = userEvent.setup(), fetchMock = team();
  await user.click(await screen.findByRole('button', { name: 'Redefinir acesso de Maria' }));
  const dialog = screen.getByRole('dialog', { name: 'Redefinir acesso do funcionário' });
  const password = (within(dialog).getByLabelText('Senha temporária') as HTMLInputElement).value;
  await user.click(within(dialog).getByRole('button', { name: 'Confirmar redefinição' }));
  const delivered = await screen.findByRole('dialog', { name: 'Entregar acesso temporário' });
  expect(within(delivered).getByLabelText('Senha temporária')).toHaveValue(password);
  expect(within(active()).getByText('Maria')).toBeVisible();
  expect(fetchMock).toHaveBeenCalledWith('/api/staff/2/password', expect.objectContaining({ method: 'POST', body: JSON.stringify({ password }) }));
});

it('cadastra email de recuperação para funcionário existente', async () => {
  const user = userEvent.setup(), fetchMock = team();
  await user.click(await screen.findByRole('button', { name: 'Editar email de Maria' }));
  const dialog = screen.getByRole('dialog', { name: 'Email de recuperação' });
  await user.clear(within(dialog).getByLabelText('Email'));
  await user.type(within(dialog).getByLabelText('Email'), 'maria@example.com');
  await user.click(within(dialog).getByRole('button', { name: 'Salvar email' }));
  expect(await screen.findByText('Email de recuperação atualizado.')).toBeVisible();
  expect(await within(active()).findByText('maria@example.com')).toBeVisible();
  expect(fetchMock).toHaveBeenCalledWith('/api/staff/2/email', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ email: 'maria@example.com' }),
  }));
});

it('exige email ao reativar funcionário de cadastro antigo sem endereço', async () => {
  const user = userEvent.setup(), fetchMock = team({ removed: true, missingEmail: true });
  await user.click(await within(inactive()).findByRole('button', { name: 'Reativar Maria' }));
  const dialog = screen.getByRole('dialog', { name: 'Reativar funcionário' });
  await user.click(within(dialog).getByRole('button', { name: 'Confirmar reativação' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Informe um email válido para recuperação.');
  expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
  await user.type(within(dialog).getByLabelText('Email'), 'maria@example.com');
  await user.click(within(dialog).getByRole('button', { name: 'Confirmar reativação' }));
  expect(await screen.findByText('Conta de Maria reativada com sucesso.')).toBeVisible();
});
