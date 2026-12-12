const pad = (n) => String(n).padStart(2, '0');
export function dayKey(d) {
  return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-');
}
export function cutoff(day) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d + 1, 1).getTime();
}
export function naturalDay(now) {
  const d = new Date(now);
  if (d.getHours() < 1) d.setDate(d.getDate() - 1);
  return dayKey(d);
}
