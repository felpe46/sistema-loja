import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { User } from '../../domain/models';
import { App } from '../../app/App';
import { clearMutationKeys } from '../../services/http';

const token = 'a'.repeat(64);
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
function setup(path: string, invalid = false, recovery?: () => Promise<Response> | Response, initialUser: User | null = null) {
  clearMutationKeys();
  window.history.replaceState({}, '', path);
  const fetchMock = vi.fn(async (url: string) => {
    if (url === '/api/session') return json({ user: initialUser, setup: false, local: true });
    if (url === '/api/recovery') return recovery ? recovery() : json({ sent: true, email: 'admin@example.com', message: 'Link de recuperação enviado. Confira sua caixa de entrada e o spam.', expires: Date.now() + 300000 });
    if (url === '/api/recovery/validate') return invalid ? json({ error: 'Link inválido ou expirado.' }, 400) : json({ expires: Date.now() + 300000 });
    if (url === '/api/recovery/reset') return json({ message: 'Senha redefinida.' });
    throw Error('Consulta inesperada');
  });
  vi.stubGlobal('fetch', fetchMock);
  render(<App />);
  return fetchMock;
}

it('solicita link para administrador com usuário e email cadastrado', async () => {
  const user = userEvent.setup(), fetchMock = setup('/login');
  await user.click(await screen.findByRole('button', { name: 'Recuperar conta' }));
  expect(screen.getByRole('heading', { name: 'Recuperar conta' })).toBeVisible();
  expect(screen.getByText(/Funcionários devem pedir ao administrador/)).toBeVisible();
  expect(screen.queryByLabelText('Nova senha')).not.toBeInTheDocument();
  await user.type(screen.getByLabelText('Usuário'), 'admin');
  await user.type(screen.getByLabelText('Email'), 'admin@example.com');
  await user.click(screen.getByRole('button', { name: 'Enviar link de recuperação' }));
  const dialog = await screen.findByRole('dialog', { name: 'Link de recuperação enviado' });
  expect(within(dialog).getByText('admin@example.com')).toBeVisible();
  await user.click(within(dialog).getByRole('button', { name: 'Entendi' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith('/api/recovery', expect.objectContaining({
    body: JSON.stringify({ login: 'admin', email: 'admin@example.com' }),
  }));
});

it('bloqueia o formulário quando a página é aberta sem o link do email', async () => {
  const fetchMock = setup('/redefinir-senha');
  expect(await screen.findByRole('alert')).toHaveTextContent('Link inválido ou expirado');
  expect(screen.queryByLabelText('Nova senha')).not.toBeInTheDocument();
  expect(fetchMock.mock.calls.some(([url]) => url === '/api/recovery/validate')).toBe(false);
});

it('bloqueia o formulário para links inválidos ou expirados', async () => {
  setup('/redefinir-senha#token=' + token, true);
  expect(await screen.findByRole('alert')).toHaveTextContent('Link inválido ou expirado');
  expect(screen.queryByLabelText('Nova senha')).not.toBeInTheDocument();
});

it('valida o link, confirma as duas senhas e encerra o formulário após a redefinição', async () => {
  const user = userEvent.setup(), fetchMock = setup('/redefinir-senha#token=' + token);
  await user.type(await screen.findByLabelText('Nova senha'), '58270416');
  await user.type(screen.getByLabelText('Confirmar senha'), 'outra-senha');
  await user.click(screen.getByRole('button', { name: 'Confirmar redefinição' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('As senhas precisam ser iguais');
  expect(fetchMock.mock.calls.some(([url]) => url === '/api/recovery/reset')).toBe(false);
  await user.clear(screen.getByLabelText('Confirmar senha'));
  await user.type(screen.getByLabelText('Confirmar senha'), '58270416');
  await user.click(screen.getByRole('button', { name: 'Confirmar redefinição' }));
  expect(await screen.findByRole('heading', { name: 'Senha redefinida' })).toBeVisible();
  expect(screen.queryByLabelText('Nova senha')).not.toBeInTheDocument();
  expect(window.location.hash).toBe('');
  expect(fetchMock).toHaveBeenCalledWith('/api/recovery/reset', expect.objectContaining({
    body: JSON.stringify({ token, newPassword: '58270416', confirmPassword: '58270416' }),
  }));
});

it.each([
  [404, 'Usuário não encontrado. Confira o usuário informado.'],
  [400, 'O email informado não corresponde ao cadastrado para este usuário.'],
  [429, 'Aguarde o prazo de 5 minutos desde a última solicitação para pedir outro email.'],
  [503, 'Não foi possível enviar o link de recuperação. Tente novamente após cinco minutos.'],
])('mostra o erro de recuperação e permite nova tentativa para a resposta %i', async (status, message) => {
  const user = userEvent.setup();
  setup('/login', false, () => json({ error: message }, Number(status)));
  await user.click(await screen.findByRole('button', { name: 'Recuperar conta' }));
  await user.type(screen.getByLabelText('Usuário'), 'admin');
  await user.type(screen.getByLabelText('Email'), 'admin@example.com');
  await user.click(screen.getByRole('button', { name: 'Enviar link de recuperação' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(String(message));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Enviar link de recuperação' })).toBeEnabled();
});

it('aguarda a confirmação do envio antes de abrir o popup', async () => {
  const user = userEvent.setup();
  let confirm!: (response: Response) => void;
  setup('/login', false, () => new Promise<Response>((resolve) => { confirm = resolve; }));
  await user.click(await screen.findByRole('button', { name: 'Recuperar conta' }));
  await user.type(screen.getByLabelText('Usuário'), 'admin');
  await user.type(screen.getByLabelText('Email'), 'admin@example.com');
  await user.click(screen.getByRole('button', { name: 'Enviar link de recuperação' }));
  expect(screen.getByRole('button', { name: 'Aguarde…' })).toBeDisabled();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  confirm(json({ sent: true, email: 'admin@example.com', message: 'Link enviado.', expires: Date.now() + 300000 }));
  expect(await screen.findByRole('dialog', { name: 'Link de recuperação enviado' })).toBeVisible();
});

it('exige confirmação explícita de envio e rejeita respostas genéricas de versões antigas', async () => {
  const user = userEvent.setup();
  setup('/login', false, () => json({ message: 'Se os dados corresponderem, enviaremos um link.' }));
  await user.click(await screen.findByRole('button', { name: 'Recuperar conta' }));
  await user.type(screen.getByLabelText('Usuário'), 'admin');
  await user.type(screen.getByLabelText('Email'), 'admin@example.com');
  await user.click(screen.getByRole('button', { name: 'Enviar link de recuperação' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível confirmar o envio do email. Tente novamente.');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('encerra a sessão antiga após redefinir e abre o login para usar a nova senha', async () => {
  const user = userEvent.setup();
  setup('/redefinir-senha#token=' + token, false, undefined,
    { id: 1, name: 'Admin', login: 'admin', role: 'admin', mfa_enabled: true });
  await user.type(await screen.findByLabelText('Nova senha'), '58270416');
  await user.type(screen.getByLabelText('Confirmar senha'), '58270416');
  await user.click(screen.getByRole('button', { name: 'Confirmar redefinição' }));
  expect(await screen.findByRole('heading', { name: 'Senha redefinida' })).toBeVisible();
  await user.click(screen.getByRole('link', { name: 'Ir para o login' }));
  expect(await screen.findByRole('heading', { name: 'Entrar no balcão' })).toBeVisible();
});
