import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { it, expect, vi } from 'vitest';
import { ItemForm } from './ItemForm';
it('salva quantidade e observação informadas no componente', async () => {
  const save = vi.fn(),
    close = vi.fn(),
    user = userEvent.setup();
  render(<ItemForm name="Sanduíche" onSave={save} onClose={close} />);
  await user.clear(screen.getByLabelText('Quantidade'));
  await user.type(screen.getByLabelText('Quantidade'), '2');
  await user.type(screen.getByLabelText('Observação'), 'Sem cebola');
  await user.click(screen.getByRole('button', { name: 'Salvar item' }));
  expect(save).toHaveBeenCalledWith({ qty: 2, notes: 'Sem cebola', reason: '' });
  expect(close).toHaveBeenCalled();
});
it('mostra falha da operação sem fechar o formulário', async () => {
  const close = vi.fn();
  render(
    <ItemForm
      name="Suco"
      onSave={() => Promise.reject(Error('O pedido mudou. Confira os itens novamente.'))}
      onClose={close}
    />,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Salvar item' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'O pedido mudou. Confira os itens novamente.',
  );
  expect(close).not.toHaveBeenCalled();
});
