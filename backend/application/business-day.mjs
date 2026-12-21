import { admin, check } from '../domain/validation.mjs';
import { cutoff, dayKey, naturalDay } from '../domain/business-day.mjs';
import { reportPeriod } from '../domain/report-period.mjs';
import { summarizeSales } from '../domain/sales-report.mjs';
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
    const range = reportPeriod(period, dayKey(new Date(clock())));
    const size = orders.reportSize(range.from, range.to, 5000);
    check(Object.values(size).every((count) => count <= 5000),
      'Este período contém muitos lançamentos. Selecione um intervalo menor.', 400);
    const days = repository.totals(range.from, range.to);
    const finished = orders.closed(range.from, range.to);
    return {
      ...range,
      days,
      sales: summarizeSales(days, finished, orders.salePayments(range.from, range.to)),
      orders: finished,
      payments: orders.periodPayments(range.from, range.to),
    };
  }
  return { active, close, report, canClose: (day) => day === naturalDay(clock()) };
}
