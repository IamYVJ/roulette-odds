// format.js — shared display formatters.

export function pct(x, digits = 2) {
  if (!Number.isFinite(x)) return '—';
  return `${(x * 100).toFixed(digits)}%`;
}

export function signed(x, digits = 4) {
  if (!Number.isFinite(x)) return '—';
  const s = x.toFixed(digits);
  return x > 0 ? `+${s}` : s;
}

export function money(x, digits = 2) {
  if (!Number.isFinite(x)) return '—';
  const sign = x < 0 ? '-' : '';
  return `${sign}${Math.abs(x).toFixed(digits)}`;
}

export function num(x, digits = 2) {
  if (!Number.isFinite(x)) return '—';
  return x.toFixed(digits);
}

export function ratioToOne(payout) {
  if (!Number.isFinite(payout)) return '—';
  return `${payout} to 1`;
}

export function fraction(numer, denom) {
  return `${numer}/${denom}`;
}

export function intc(x) {
  if (!Number.isFinite(x)) return '—';
  return Math.round(x).toLocaleString();
}
