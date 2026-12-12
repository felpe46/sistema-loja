import { admin, check, field, integer } from '../domain/validation.mjs';
export function createProducts(repository) {
  function save(data, user) {
    admin(user);
    const result = repository.save(
      data.id ? integer(data.id) : null,
      field(data.name, 'produto'),
      field(data.category, 'categoria', 50),
      integer(data.price),
    );
    check(result, 'Produto indisponível.', 409);
    return {};
  }
  function remove(data, user) {
    admin(user);
    check(repository.remove(integer(data.id)), 'Produto indisponível.', 409);
    return {};
  }
  return { save, remove, list: repository.list };
}
