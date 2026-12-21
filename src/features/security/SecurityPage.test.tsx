import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { App } from '../../app/App';
import { clearMutationKeys } from '../../services/http';
import type { User } from '../../domain/models';
const staff: User = { id: 2, name: 'Maria', login: 'maria', role: 'staff', must_change_password: false, mfa_enabled: false, needs_mfa_setup: false };
const admin: User = { ...staff, id: 1, name: 'Gerência', login: 'admin', role: 'admin', mfa_enabled: true };
const codes = ['abcd-1234-abcd-1234-abcd-1234', 'abcd-1234-abcd-1234-abcd-5678'];
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
function setup(initial: User | null, handler?: (url: string, options?: RequestInit) => Response | undefined) {
  clearMutationKeys();
  let current = initial;
  const setUser = (value: User) => { current = value; };
  const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
    const handled = handler?.(url, options); if (handled) return handled;
    if (url === '/api/session') return json({ user: current, setup: false, local: true, csrf_token: 'csrf-de-teste' });
    if (url === '/api/security/account') return json({ user: current, recovery_remaining: 10, idle_minutes: 30, lifetime_hours: 12 });
    if (url === '/api/security/sessions') return json([]);
    if (url === '/api/orders/board') return json({ revision: 'inicio', orders: [], dispatched: [] });
    if (url === '/api/state') return json({ orders: [], products: [], staff: [], day: '2026-12-18', today: '2026-12-18' });
    throw Error('Consulta inesperada: ' + url);
  });
  vi.stubGlobal('fetch', fetchMock); render(<App />);
  return { fetchMock, setUser };
}
it('restringe o primeiro acesso à troca de senha pessoal e envia proteção CSRF', async () => {
  const user = userEvent.setup(); window.history.replaceState({}, '', '/pedidos');
  const state = setup({ ...staff, must_change_password: true }, (url) => {
    if (url === '/api/security/password') { state.setUser(staff); return json({ user: staff, csrf_token: 'csrf-rotacionado' }); }
  });
  expect(await screen.findByRole('heading', { name: 'Definir senha pessoal' })).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Pedidos' })).not.toBeInTheDocument();
  expect(state.fetchMock.mock.calls.some(([url]) => url === '/api/state' || url === '/api/orders/board')).toBe(false);
  await user.type(screen.getByLabelText('Senha atual'), 'acesso-temporario');
  await user.type(screen.getByLabelText('Nova senha pessoal'), '58270416');
  await user.type(screen.getByLabelText('Confirmar nova senha'), '58270416');
  await user.click(screen.getByRole('button', { name: 'Salvar senha pessoal' }));
  expect(await screen.findByText('Senha pessoal atualizada. Os outros acessos foram encerrados.')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Pedidos' })).toBeVisible();
  const call = state.fetchMock.mock.calls.find(([url]) => url === '/api/security/password');
  expect(new Headers(call?.[1]?.headers).get('X-CSRF-Token')).toBe('csrf-de-teste');
});
it('solicita segundo fator antes de liberar o login', async () => {
  const user = userEvent.setup(); window.history.replaceState({}, '', '/login');
  const state = setup(null, (url) => {
    if (url === '/api/login') return json({ requires_mfa: true, challenge: 'desafio-temporario' });
    if (url === '/api/login/mfa') { state.setUser(admin); return json({ user: admin, csrf_token: 'csrf-confirmado' }); }
  });
  await screen.findByRole('heading', { name: 'Entrar no balcão' });
  await user.type(screen.getByLabelText('Usuário'), 'admin');
  await user.type(screen.getByLabelText('Senha'), 'uma-frase-pessoal-segura');
  await user.click(screen.getByRole('button', { name: 'Entrar' }));
  expect(await screen.findByRole('heading', { name: 'Confirme seu acesso' })).toBeVisible();
  expect(state.fetchMock.mock.calls.some(([url]) => url === '/api/state' || url === '/api/orders/board')).toBe(false);
  await user.type(screen.getByLabelText('Código do autenticador ou de recuperação'), '123456');
  await user.click(screen.getByRole('button', { name: 'Confirmar acesso' }));
  expect(await screen.findByRole('heading', { name: 'Pedidos do delivery' })).toBeVisible();
  expect(state.fetchMock).toHaveBeenCalledWith('/api/login/mfa', expect.objectContaining({ body: JSON.stringify({ challenge: 'desafio-temporario', code: '123456' }) }));
});
it('configura autenticador e exige confirmação de que os códigos foram guardados', async () => {
  const user = userEvent.setup(); window.history.replaceState({}, '', '/seguranca');
  const state = setup({ ...admin, mfa_enabled: false, needs_mfa_setup: true }, (url) => {
    if (url === '/api/security/mfa/enrollment') return json({ enrollment: 'cadastro-mfa', secret: 'JBSWY3DPEHPK3PXP', uri: 'otpauth://totp/Comanda?secret=JBSWY3DPEHPK3PXP' });
    if (url === '/api/security/mfa/confirm') { state.setUser(admin); return json({ user: admin, recovery_codes: codes, csrf_token: 'csrf-rotacionado' }); }
  });
  await user.click(await screen.findByRole('button', { name: 'Configurar autenticador' }));
  expect(await screen.findByText('JBSWY3DPEHPK3PXP')).toBeVisible();
  await user.type(screen.getByLabelText('Código de seis dígitos'), '123456');
  await user.click(screen.getByRole('button', { name: 'Ativar autenticador' }));
  const dialog = await screen.findByRole('dialog', { name: 'Guarde seus códigos de recuperação' });
  expect(within(dialog).getByText(codes[0])).toBeVisible();
  expect(within(dialog).getByRole('button', { name: 'Continuar' })).toBeDisabled();
  await user.click(within(dialog).getByLabelText('Guardei os códigos em local seguro'));
  await user.click(within(dialog).getByRole('button', { name: 'Continuar' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.getByRole('link', { name: 'Equipe' })).toBeVisible();
});
it('pede confirmação recente e repete a operação com a sessão renovada', async () => {
  const user = userEvent.setup(); window.history.replaceState({}, '', '/seguranca'); let confirmed = false;
  const state = setup(admin, (url) => {
    if (url === '/api/session' && confirmed) return json({ user: admin, csrf_token: 'csrf-renovado', setup: false, local: true });
    if (url === '/api/security/recovery-codes') return confirmed ? json({ recovery_codes: codes }) : json({ error: 'Confirme sua identidade.', code: 'REAUTH_REQUIRED' }, 403);
    if (url === '/api/security/reauth') { confirmed = true; return json({ user: admin, csrf_token: 'csrf-renovado' }); }
  });
  await user.click(await screen.findByRole('button', { name: 'Gerar novos códigos de recuperação' }));
  const dialog = await screen.findByRole('dialog', { name: 'Confirme sua identidade' });
  await user.type(within(dialog).getByLabelText('Sua senha'), 'uma-frase-pessoal-segura');
  await user.type(within(dialog).getByLabelText('Código do autenticador ou de recuperação'), '123456');
  await user.click(within(dialog).getByRole('button', { name: 'Confirmar identidade' }));
  expect(await screen.findByRole('dialog', { name: 'Guarde seus códigos de recuperação' })).toBeVisible();
  const attempts = state.fetchMock.mock.calls.filter(([url]) => url === '/api/security/recovery-codes');
  expect(attempts).toHaveLength(2);
  // A consulta da sessão recupera o token atual antes da repetição.
  expect(new Headers(attempts[1][1]?.headers).get('X-CSRF-Token')).toBe('csrf-renovado');
});
it('fecha a confirmação pendente quando a sessão expira e retorna ao login', async () => {
  const user = userEvent.setup(); window.history.replaceState({}, '', '/seguranca');
  setup(admin, (url) => {
    if (url === '/api/security/recovery-codes') return json({ error: 'Confirme sua identidade.', code: 'REAUTH_REQUIRED' }, 403);
    if (url === '/api/security/reauth') return json({ error: 'Entre para continuar.' }, 401);
  });
  await user.click(await screen.findByRole('button', { name: 'Gerar novos códigos de recuperação' }));
  const dialog = await screen.findByRole('dialog', { name: 'Confirme sua identidade' });
  await user.type(within(dialog).getByLabelText('Sua senha'), 'uma-frase-pessoal-segura');
  await user.type(within(dialog).getByLabelText('Código do autenticador ou de recuperação'), '123456');
  await user.click(within(dialog).getByRole('button', { name: 'Confirmar identidade' }));
  expect(await screen.findByRole('heading', { name: 'Entrar no balcão' })).toBeVisible();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('confirma o login com o código enviado por email', async () => {
  const user = userEvent.setup(); window.history.replaceState({}, '', '/login');
  const emailAdmin = { ...admin, email: 'admin@example.com', mfa_method: 'email' as const };
  const state = setup(null, (url) => {
    if (url === '/api/login') return json({ requires_mfa: true, challenge: 'desafio-email', mfa_method: 'email' });
    if (url === '/api/login/mfa') { state.setUser(emailAdmin); return json({ user: emailAdmin, csrf_token: 'csrf-email' }); }
  });
  await screen.findByRole('heading', { name: 'Entrar no balcão' });
  await user.type(screen.getByLabelText('Usuário'), 'admin');
  await user.type(screen.getByLabelText('Senha'), '58270416');
  await user.click(screen.getByRole('button', { name: 'Entrar' }));
  expect(await screen.findByLabelText('Código recebido por email')).toHaveAttribute('maxlength', '6');
  expect(screen.getByText(/cinco minutos/)).toBeVisible();
  await user.type(screen.getByLabelText('Código recebido por email'), '537028');
  await user.click(screen.getByRole('button', { name: 'Confirmar acesso' }));
  expect(await screen.findByRole('heading', { name: 'Pedidos do delivery' })).toBeVisible();
  expect(state.fetchMock).toHaveBeenCalledWith('/api/login/mfa', expect.objectContaining({
    body: JSON.stringify({ challenge: 'desafio-email', code: '537028' }),
  }));
});
