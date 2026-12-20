import { check } from './validation.mjs';

export function email(value) {
  check(typeof value === 'string' && value.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()), 'Informe um email válido.');
  return value.trim().toLowerCase();
}
