/**
 * Monthly seasons. Each calendar month (in the league's time zone) is one season: twelve a year.
 * The player with the highest net worth when the month ends is that season's champion.
 */

/** Offset of `tz` from UTC at `at`, in ms (positive east of UTC). */
function tzOffset(at: number, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(at));
  const n = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const asUtc = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'));
  return asUtc - Math.floor(at / 1000) * 1000;
}

/** Year and month (1–12) of `at` in `tz`. */
export function zonedYearMonth(at: number, tz: string): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: 'numeric' }).formatToParts(new Date(at));
  return { year: Number(parts.find((p) => p.type === 'year')!.value), month: Number(parts.find((p) => p.type === 'month')!.value) };
}

/** Season key like "2026-12" for the month containing `at`. */
export function seasonKey(at: number, tz: string): string {
  const { year, month } = zonedYearMonth(at, tz);
  return `${year}-${String(month).padStart(2, '0')}`;
}

/** Epoch ms of local midnight on the 1st of the given month in `tz`. */
export function monthStart(year: number, month: number, tz: string): number {
  const guess = Date.UTC(year, month - 1, 1, 0, 0, 0);
  let t = guess - tzOffset(guess, tz);
  t = guess - tzOffset(t, tz); // settle across DST changes
  return t;
}

/** When the season containing `at` ends (start of the next month). */
export function seasonEndsAt(at: number, tz: string): number {
  const { year, month } = zonedYearMonth(at, tz);
  return month === 12 ? monthStart(year + 1, 1, tz) : monthStart(year, month + 1, tz);
}

/** "December 2026" for a key like "2026-12". */
export function seasonLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** "12d 4h", "3h 20m", "45m" until `endsAt`. */
export function timeLeft(endsAt: number, now = Date.now()): string {
  const ms = Math.max(0, endsAt - now);
  const d = Math.floor(ms / 86_400_000), h = Math.floor((ms % 86_400_000) / 3_600_000), m = Math.floor((ms % 3_600_000) / 60_000);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${Math.max(1, m)}m`;
}
