export class Problem extends Error {
  constructor(message, status = 400, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export function check(condition, message, status) {
  if (!condition) throw new Problem(message, status);
}
export function field(value, label, max = 80) {
  check(
    typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max,
    'Confira o campo ' + label + '.',
  );
  return value.trim();
}
export function integer(value, min = 1, max = 99999999) {
  check(Number.isSafeInteger(value) && value >= min && value <= max, 'Valor ou quantidade inválida.');
  return value;
}
export function admin(user) {
  check(user?.role === 'admin', 'Acesso exclusivo da administração.', 403);
}
export function notes(value = '') {
  check(typeof value === 'string' && value.length <= 500, 'Use até 500 caracteres na observação.');
  return value.trim();
}
