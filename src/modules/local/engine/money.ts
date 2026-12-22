import { clock, HOUR } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { mirror } from '@/mirror';
import type { Cents, Ms } from '@/contracts/common';

/** Units of local money per dollar. Real rates replace these as soon as the world can be reached. */
const ABOUT: Record<string, number> = {
  USD: 1,
  JMD: 160,
  GBP: 0.76,
  EUR: 0.87,
  CAD: 1.39,
  AUD: 1.52,
  TTD: 6.77,
  BBD: 2,
  NGN: 1450,
  KES: 129,
  GHS: 11.5,
  ZAR: 17.2,
  INR: 89,
  SGD: 1.29,
  JPY: 155,
  BRL: 5.35,
  MXN: 18.3
};

const CURRENCY: Record<string, string> = {
  JM: 'JMD',
  GB: 'GBP',
  IE: 'EUR',
  DE: 'EUR',
  FR: 'EUR',
  ES: 'EUR',
  NL: 'EUR',
  IT: 'EUR',
  PT: 'EUR',
  AT: 'EUR',
  BE: 'EUR',
  FI: 'EUR',
  GR: 'EUR',
  CA: 'CAD',
  AU: 'AUD',
  TT: 'TTD',
  BB: 'BBD',
  NG: 'NGN',
  KE: 'KES',
  GH: 'GHS',
  ZA: 'ZAR',
  IN: 'INR',
  SG: 'SGD',
  JP: 'JPY',
  BR: 'BRL',
  MX: 'MXN'
};

/** Where no rate is known, prices are written in dollars. */
export const currencyOf = (countryCode: string): string => CURRENCY[countryCode.toUpperCase()] ?? 'USD';

const rates = createSlice('localRates', () => ({ at: 0, perUsd: ABOUT }));

/** Real exchange rates, twice a day at most. */
export async function refreshRates(at: Ms = clock.now()): Promise<void> {
  if (at - rates.get().at < 12 * HOUR) return;
  const answer = await mirror.raw('https://open.er-api.com/v6/latest/USD');
  if (answer?.status !== 200) return;
  try {
    const found = (JSON.parse(answer.body) as { rates?: Record<string, unknown> }).rates ?? {};
    const perUsd = Object.fromEntries(
      Object.entries(ABOUT).map(([code, about]) => {
        const rate = Number(found[code]);
        // A currency does not move by half overnight; an answer that says so is broken.
        return [code, rate > about / 3 && rate < about * 3 ? rate : about];
      })
    );
    rates.set((s) => Object.assign(s, { at, perUsd }));
  } catch {
    // Yesterday's rates will do.
  }
}

export const perUsd = (currency: string): number => rates.get().perUsd[currency] ?? ABOUT[currency] ?? 1;
export const toCents = (amount: number, currency: string, rate = perUsd(currency)): Cents =>
  Math.round((amount / rate) * 100);

const WHOLE = new Set(['JPY']);
/** Rounded the way that money is counted. */
export const round = (amount: number, currency: string): number =>
  WHOLE.has(currency) ? Math.round(amount) : Math.round((amount + Number.EPSILON) * 100) / 100;

const SIGN: Record<string, string> = {
  JMD: 'J$',
  TTD: 'TT$',
  BBD: 'Bds$',
  CAD: '$',
  AUD: '$',
  SGD: 'S$',
  MXN: '$',
  USD: '$',
  GBP: '\u00a3',
  EUR: '\u20ac',
  NGN: '\u20a6',
  KES: 'KSh ',
  GHS: 'GH\u20b5',
  ZAR: 'R',
  INR: '\u20b9',
  JPY: '\u00a5',
  BRL: 'R$'
};
export const signOf = (currency: string): string => SIGN[currency] ?? '$';

/** As it is printed there: 'J$11,138.63', '-£4.20'. `sign` replaces the symbol, e.g. a plain dollar on a local bill. */
export function cash(amount: number, currency: string, sign = signOf(currency)): string {
  const digits = WHOLE.has(currency) ? 0 : 2;
  const text = Math.abs(amount).toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  });
  return `${amount < 0 ? '-' : ''}${sign}${text}`;
}
