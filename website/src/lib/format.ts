// Formatting for recorded quantities and simulated time (360-day year, 30-day month, four 90-day seasons).

export const DAYS_PER_YEAR = 360;
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;

const nf = new Intl.NumberFormat('en-GB');
export const fmt = (n: number | null | undefined, digits = 0): string =>
  n === null || n === undefined || Number.isNaN(n)
    ? '—'
    : digits
      ? n.toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits })
      : nf.format(Math.round(n));

export const signed = (n: number, digits = 0) => (n > 0 ? '+' : n < 0 ? '−' : '±') + fmt(Math.abs(n), digits);

/** Year number (1-based) of a simulated day. Year N runs from day (N-1)*360 to day N*360-1. */
export const yearOf = (t: number) => Math.floor(t / DAYS_PER_YEAR) + 1;
export const dayOfYear = (t: number) => (((t % DAYS_PER_YEAR) + DAYS_PER_YEAR) % DAYS_PER_YEAR) + 1;
export const seasonOf = (t: number) => SEASONS[Math.floor((((t % 360) + 360) % 360) / 90)] ?? 'spring';

export function dayLabel(t: number): string {
  return `Year ${yearOf(t)}, ${seasonOf(t)}`;
}
export function stamp(t: number): string {
  return `Y${String(yearOf(t)).padStart(3, '0')} · D${String(dayOfYear(t)).padStart(3, '0')}`;
}
/** Age in whole years at day t for a person born at birthT (founders have negative birth days). */
export const ageAt = (birthT: number, t: number) => Math.floor((t - birthT) / DAYS_PER_YEAR);

export const plural = (n: number, one: string, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;

export const techName = (id: string) => id.replace(/_/g, ' ');
export const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

export function pct(n: number | null | undefined, digits = 0): string {
  return n === null || n === undefined ? '—' : `${fmt(n, digits)} %`;
}

/** "reply:r3-p0011:institution:120" style id for a situation id. */
export const replyId = (situation: string) => `reply:${situation}`;

export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV'];
