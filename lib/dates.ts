// Date helpers on plain 'YYYY-MM-DD' strings (timezone-safe: no Date parsing of local time).

export function ymd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseYmd(value: string): Date {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(value: string, days: number): string {
  const date = parseYmd(value);
  date.setDate(date.getDate() + days);
  return ymd(date);
}

export function diffDays(from: string, to: string): number {
  return Math.round((parseYmd(to).getTime() - parseYmd(from).getTime()) / 86_400_000);
}

export function periodOf(value: string): string {
  return value.slice(0, 7);
}

export function shiftPeriod(period: string, months: number): string {
  const [y, m] = period.split('-').map(Number);
  const date = new Date(y, m - 1 + months, 1);
  return ymd(date).slice(0, 7);
}

export function daysInPeriod(period: string): string[] {
  const [y, m] = period.split('-').map(Number);
  const count = new Date(y, m, 0).getDate();
  return Array.from({ length: count }, (_, i) => `${period}-${String(i + 1).padStart(2, '0')}`);
}

/** Monday of the week containing the date. */
export function weekStart(value: string): string {
  const day = parseYmd(value).getDay(); // 0 = Sunday
  return addDays(value, day === 0 ? -6 : 1 - day);
}

/** Today in WIB unless overridden (DEMO_TODAY=YYYY-MM-DD). */
export function today(): string {
  const override = process.env.DEMO_TODAY;
  if (override && /^\d{4}-\d{2}-\d{2}$/.test(override)) return override;
  const wib = new Date(Date.now() + (7 * 60 + new Date().getTimezoneOffset()) * 60_000);
  return ymd(wib);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const MONTHS_LONG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

export function fmtDate(value: string, withDay = false): string {
  const date = parseYmd(value);
  const base = `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
  return withDay ? `${DAYS[date.getDay()]}, ${base}` : base;
}

export function fmtShort(value: string): string {
  const date = parseYmd(value);
  return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

export function fmtPeriod(period: string): string {
  const [y, m] = period.split('-').map(Number);
  return `${MONTHS_LONG[m - 1]} ${y}`;
}

export function dayName(value: string): string {
  return DAYS[parseYmd(value).getDay()];
}
