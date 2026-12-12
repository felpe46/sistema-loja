import { admin, check } from '../domain/validation.mjs';
import { cutoff, dayKey, naturalDay } from '../domain/business-day.mjs';
export function createBusinessDay(repository, orders, clock) {
  function active(now) {
    const day = naturalDay(now),
      previous = repository.current();
    if (previous && previous >= day) return previous;
    if (previous) repository.close(previous, cutoff(previous), 'automatic');
    repository.add(day);
    return day;
  }
  function close(data, user, day, now) {
    admin(user);
    check(data.day === day && day === naturalDay(now), 'O movimento já foi encerrado.', 409);
    check(
      data.last === repository.last(day),
      'O caixa recebeu outro lançamento. Confira os valores antes de encerrar.',
      409,
    );
    repository.close(day, now, 'manual', user.id);
    repository.add(dayKey(new Date(cutoff(day))));
    return {};
  }
  function report(user, period) {
    admin(user);
    check(typeof period === 'string' && /^\d{4}-\d{2}(-\d{2})?$/.test(period), 'Escolha um dia ou mês.');
    const prefix = period + '%';
    return {
      period,
      days: repository.totals(prefix),
      orders: orders.closed(prefix),
      payments: orders.periodPayments(prefix),
    };
  }
  return { active, close, report, canClose: (day) => day === naturalDay(clock()) };
}
