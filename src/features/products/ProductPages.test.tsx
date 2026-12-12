import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi, describe, it, expect } from 'vitest';
import { ProductForm, ProductsPage } from './ProductPages';
import { clearMutationKeys } from '../../services/http';
function form() {
  render(
    <MemoryRouter initialEntries={['/novo']}>
      <Routes>
        <Route path="/novo" element={<ProductForm product={null} />} />
        <Route path="/cardapio" element={<p>Produto cadastrado</p>} />
      </Routes>
    </MemoryRouter>,
  );
}
async function fill() {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Nome do produto'), 'Suco');
  await user.type(screen.getByLabelText('Categoria'), 'Bebidas');
  await user.type(screen.getByLabelText('Preço de balcão (R$)'), '12,50');
  return user;
}
describe('cadastro de produtos', () => {
  it('valida campos antes de enviar à API', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    form();
    await userEvent.click(screen.getByRole('button', { name: 'Salvar produto' }));
    expect(screen.getByText('Informe o nome do produto.')).toBeVisible();
    expect(screen.getByText('Informe um preço maior que zero.')).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('envia o preço em centavos e atualiza a navegação após sucesso da API', async () => {
    clearMutationKeys();
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    form();
    const user = await fill();
    await user.click(screen.getByRole('button', { name: 'Salvar produto' }));
    expect(await screen.findByText('Produto cadastrado')).toBeVisible();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/products',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ name: 'Suco', category: 'Bebidas', price: 1250 }),
      }),
    );
  });
  it('preserva campos e permite tentar novamente quando a API falha', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'Produto duplicado.' }), { status: 409 }),
      )
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    form();
    const user = await fill();
    await user.click(screen.getByRole('button', { name: 'Salvar produto' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Produto duplicado.');
    expect(screen.getByLabelText('Nome do produto')).toHaveValue('Suco');
    await user.click(screen.getByRole('button', { name: 'Salvar produto' }));
    expect(await screen.findByText('Produto cadastrado')).toBeVisible();
  });
});
it('exibe erro de listagem, tenta novamente e mostra dados da API', async () => {
  const fetchMock = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          {
            id: 1,
            name: 'Suco',
            category: 'Bebidas',
            price: 1000,
            stock_enabled: 0,
            stock: 0,
            stock_minimum: 0,
            stock_version: 0,
          },
        ]),
        { status: 200 },
      ),
    );
  vi.stubGlobal('fetch', fetchMock);
  render(
    <MemoryRouter>
      <ProductsPage />
    </MemoryRouter>,
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('Sem conexão com o servidor.');
  await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
  await waitFor(() => expect(screen.getByText('Suco')).toBeVisible());
});
