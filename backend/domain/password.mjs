import { check } from './validation.mjs';
const common = new Set(['123456789012345', '1234567890123456', 'passwordpassword', 'senha12345678901', 'qwertyuiopasdfgh']);
export function password(value) {
  check(typeof value === 'string' && Array.from(value).length >= 8 && Array.from(value).length <= 128,
    'Use uma senha de 8 a 128 caracteres. Uma frase com palavras aleatórias facilita lembrar.');
  check(!common.has(value.toLowerCase()) && !/^(.)\1+$/.test(value), 'Escolha uma senha menos previsível.');
  return value;
}
