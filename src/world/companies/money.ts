import { clock, HOUR } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { abroad } from './state';
import type { Cents } from '@/contracts/common';

/** Units per dollar, about, as of December 2026. The real rates replace them as soon as the world can be reached. */
const ABOUT: Record<string, number> = {
  USD: 1,
  JMD: 160,
  CAD: 1.39,
  TTD: 6.77,
  BBD: 2,
  BSD: 1,
  DOP: 63,
  KYD: 0.83,
  BRL: 5.35,
  MXN: 18.3,
  ARS: 1450,
  COP: 3850,
  GBP: 0.76,
  EUR: 0.87,
  CHF: 0.8,
  PLN: 3.7,
  SEK: 9.5,
  TRY: 43,
  ILS: 3.3,
  AED: 3.67,
  SAR: 3.75,
  INR: 89,
  PKR: 281,
  BDT: 122,
  SGD: 1.29,
  HKD: 7.78,
  CNY: 7.08,
  JPY: 155,
  KRW: 1450,
  IDR: 16_600,
  PHP: 58,
  VND: 26_300,
  AUD: 1.52,
  NZD: 1.73,
  ZAR: 17.2,
  NGN: 1450,
  KES: 129,
  GHS: 11.5,
  EGP: 47.5
};

let asking = false;
/** Real exchange rates, once a day, and only when somebody looks at a price. */
export async function refreshRates(): Promise<void> {
  const at = clock.now();
  if (asking || at - abroad.get().rates.at < 24 * HOUR) return;
  asking = true;
  try {
    const answer = await mirror.raw('https://open.er-api.com/v6/latest/USD');
    if (answer?.status !== 200) return;
    const found = (JSON.parse(answer.body) as { rates?: Record<string, unknown> }).rates ?? {};
    const perUsd = Object.fromEntries(
      Object.entries(found).flatMap(([code, value]) => {
        const rate = Number(value);
        const about = ABOUT[code];
        // An answer that is off by three times is broken.
        return rate > 0 && (!about || (rate > about / 3 && rate < about * 3)) ? [[code, rate]] : [];
      })
    );
    if (Object.keys(perUsd).length) abroad.set((s) => void (s.rates = { at, perUsd }));
  } catch {
    // Without the network the ones above will do.
  } finally {
    asking = false;
  }
}

const perUsd = (currency: string): number => abroad.get().rates.perUsd[currency] ?? ABOUT[currency] ?? 1;
export const centsOf = (units: number, currency: string): Cents =>
  Math.round((units / perUsd(currency)) * 100);
export const unitsOf = (cents: Cents, currency: string): number => (cents / 100) * perUsd(currency);

/** Dollars of other countries say whose they are. */
const SIGN: Record<string, string> = {
  JMD: 'J$',
  CAD: 'C$',
  TTD: 'TT$',
  BBD: 'Bds$',
  BSD: 'B$',
  DOP: 'RD$',
  KYD: 'CI$',
  MXN: 'MX$',
  ARS: 'AR$',
  COP: 'COL$',
  SGD: 'S$',
  HKD: 'HK$',
  AUD: 'A$',
  NZD: 'NZ$',
  BRL: 'R$',
  AED: 'AED ',
  SAR: 'SAR ',
  CHF: 'CHF ',
  KES: 'KSh ',
  GHS: 'GH₵',
  ZAR: 'R',
  EGP: 'E£',
  TRY: '₺',
  PKR: 'Rs ',
  BDT: '৳',
  CNY: '¥',
  JPY: '¥'
};
export function local(units: number, currency: string): string {
  const round = Math.abs(units) >= 100 || Number.isInteger(units);
  const digits = { minimumFractionDigits: round ? 0 : 2, maximumFractionDigits: round ? 0 : 2 };
  const sign = SIGN[currency];
  if (sign) return `${sign}${new Intl.NumberFormat('en-US', digits).format(units)}`;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    ...digits
  }).format(units);
}
