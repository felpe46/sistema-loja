import { check } from './validation.mjs';

function monthDays(year, month) {
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= monthDays(year, month);
}

export function reportPeriod(value, today) {
  if (value && typeof value === 'object') {
    const { from, to } = value;
    check(validDate(from) && validDate(to), 'Informe as datas De e Até válidas.');
    check(from <= to, 'A data Até deve ser igual ou posterior à data De.');
    check(to <= today, 'Não é permitido selecionar datas futuras.');
    check((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) <= 365 * 86400000,
      'Selecione um intervalo de até 366 dias.');
    return { period: from === to ? from : `${from}..${to}`, from, to };
  }
  if (validDate(value)) {
    check(value <= today, 'Não é permitido selecionar datas futuras.');
    return { period: value, from: value, to: value };
  }
  check(typeof value === 'string' && /^\d{4}-\d{2}$/.test(value), 'Escolha um dia, mês ou intervalo.');
  const [year, month] = value.split('-').map(Number);
  check(year >= 1 && month >= 1 && month <= 12, 'Escolha um mês válido.');
  check(value <= today.slice(0, 7), 'Não é permitido selecionar meses futuros.');
  const last = `${value}-${monthDays(year, month)}`;
  return { period: value, from: value + '-01', to: last > today ? today : last };
}
