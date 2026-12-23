import { tryService } from '@/kernel/services';

/** Units of money per dollar, about. The real rates (module `local`) replace them as soon as the world can be reached. */
export const ABOUT_PER_USD: Record<string, number> = {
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
  MXN: 18.3,
  CNY: 7.1,
  HKD: 7.78,
  TWD: 31.5,
  KRW: 1450,
  CHF: 0.8,
  SEK: 9.4,
  NOK: 10.1,
  DKK: 6.5,
  PLN: 3.7,
  CZK: 21,
  HUF: 335,
  RON: 4.4,
  TRY: 42,
  RUB: 80,
  UAH: 42,
  ILS: 3.3,
  AED: 3.67,
  SAR: 3.75,
  QAR: 3.64,
  EGP: 47.5,
  MAD: 9.2,
  PKR: 281,
  BDT: 122,
  LKR: 305,
  IDR: 16_600,
  MYR: 4.1,
  THB: 32.3,
  VND: 26_300,
  PHP: 58.5,
  NZD: 1.75,
  ARS: 1450,
  CLP: 930,
  COP: 3800,
  PEN: 3.4
};

const ALSO: Record<string, string> = {
  RMB: 'CNY',
  YEN: 'JPY',
  EURO: 'EUR',
  $: 'USD',
  US$: 'USD',
  NTD: 'TWD'
};

/** What an amount of any currency is in dollars. Undefined where nobody here knows the currency: never one to one. */
export function inDollars(amount: number, currency: string): number | undefined {
  const typed = currency.trim().toUpperCase();
  const code = ALSO[typed] ?? typed;
  const about = ABOUT_PER_USD[code];
  if (!about || !Number.isFinite(amount)) return undefined;
  const rate = code === 'USD' ? 1 : (tryService('locality')?.perUsd(code) ?? about);
  // A rate that is off by a multiple is no rate of this currency.
  return amount / (rate > about / 3 && rate < about * 3 ? rate : about);
}
