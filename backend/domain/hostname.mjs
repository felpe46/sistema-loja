import { check } from './validation.mjs';
export function hostname(value) {
  const name = String(value || '').trim().toLowerCase();
  const labels = name.split('.');
  check(name.length <= 253 && labels.length >= 2 && /[a-z]/.test(labels.at(-1)) &&
    labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)),
  'Informe somente o domínio, sem protocolo, porta ou caminho.');
  return name;
}
