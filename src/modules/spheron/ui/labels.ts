import { HOUR, MINUTE } from '@/kernel/clock';
import type { Ms } from '@/contracts/common';

const US = 'en-US';
/** $1.07, and four digits where two would say $0.00. */
export function rate(cents: number): string {
  const usd = cents / 100;
  return `$${usd.toLocaleString(US, {
    minimumFractionDigits: 2,
    maximumFractionDigits: usd > 0 && usd < 0.1 ? 4 : 2
  })}`;
}
/** Money that counts up by the second. Never rounded up: nobody is shown more than they have. */
export const cash = (cents: number): string => {
  const whole = Math.trunc(cents + 1e-6) / 100;
  const digits = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  return `${whole < 0 ? '-' : ''}$${Math.abs(whole).toLocaleString(US, digits)}`;
};
export const day = (at: Ms): string =>
  new Date(at).toLocaleDateString(US, { month: 'short', day: 'numeric', year: 'numeric' });
export const clockTime = (at: Ms): string =>
  new Date(at).toLocaleTimeString(US, { hour: '2-digit', minute: '2-digit', hour12: false });
export const moment = (at: Ms): string => `${day(at)}, ${clockTime(at)}`;

/** '2h 04m', '9m 12s'. */
export function span(ms: Ms): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number): string => String(n).padStart(2, '0');
  if (h >= 100 * 24) return `${Math.floor(h / 24).toLocaleString(US)}d`;
  if (h >= 48) return `${Math.floor(h / 24)}d ${h % 24}h`;
  if (h) return `${h}h ${two(m)}m`;
  return m ? `${m}m ${two(s)}s` : `${s}s`;
}
export const hours = (ms: Ms): string =>
  ms < HOUR / 10 ? `${Math.ceil(ms / MINUTE)}m` : `${(ms / HOUR).toFixed(1)}h`;
/** '6a018b…29551c' */
export const shortId = (id: string): string => {
  const bare = id.replace(/^[a-z]+_/, '');
  return bare.length > 14 ? `${bare.slice(0, 6)}…${bare.slice(-6)}` : bare;
};
