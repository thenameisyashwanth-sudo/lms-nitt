const day = 86400000;

export function indiaToday() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' });
}

// Keep anniversaries on the last valid day for leap years and short months.
function shift(date: number, months: number) {
  const d = new Date(date);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + months;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Date.UTC(year, month, Math.min(last, d.getUTCDate()));
}

export function researchTimeline(registration: string | null, completion: string | null, today: string) {
  if (!registration || !completion) return null;
  const start = Date.parse(registration.slice(0, 10));
  const now = Date.parse(today);
  const end = Date.parse(completion.slice(0, 10));
  if (end <= start) return null;
  if (![start, now, end].every(Number.isFinite)) return null;
  const elapsed = Math.min(100, Math.max(0, 100 * (now - start) / (end - start)));
  const percent = now >= end ? 100 : Math.min(99, Math.floor(elapsed));
  const from = Math.min(end, Math.max(start, now));
  let months = (new Date(end).getUTCFullYear() - new Date(from).getUTCFullYear()) * 12
    + new Date(end).getUTCMonth() - new Date(from).getUTCMonth();
  if (shift(from, months) > end) months--;
  const days = (end - shift(from, months)) / day;
  const remaining = [Math.floor(months / 12), months % 12, days].map((value, i) =>
    value ? value + ' ' + ['year', 'month', 'day'][i] + (value === 1 ? '' : 's') : ''
  ).filter(Boolean).join(' ');
  const label = now < start ? 'Registration upcoming' : now === end ? 'Target date today'
    : now > end ? 'Target date passed' : remaining + ' remaining';
  return { start, end, percent, label };
}
