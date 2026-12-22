import { createSlice } from '@/kernel/slice';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { DomainQuote } from '@/contracts/web';

export const SERVICE = 'namecheap';
export const REGISTRAR = 'Namecheap';

export interface CartItem {
  name: string;
  years: number;
  autoRenew: boolean;
  privacy: boolean;
  /** Price of the first year and of each later one, as shown when it was added. */
  firstCents: Cents;
  renewalCents: Cents;
  minYears: number;
  premium: boolean;
}

export interface Order {
  id: Id;
  at: Ms;
  lines: { name: string; text: string; cents: Cents; failed?: string }[];
  feeCents: Cents;
  totalCents: Cents;
  refundedCents: Cents;
}

export const namecheap = createSlice('namecheap', () => ({
  cart: [] as CartItem[],
  /** Newest first. */
  orders: [] as Order[]
}));

/** Endings of countries are not ICANN's, so its fee does not apply to them. */
const ICANN_FEE = 20;
const COUNTRY = /\.([a-z]{2})$/;

export const feeFor = (name: string, years: number): Cents => (COUNTRY.test(name) ? 0 : ICANN_FEE * years);

export const priceFor = ({ firstCents, renewalCents, years }: CartItem): Cents =>
  firstCents + renewalCents * (years - 1);

export function totals(cart: CartItem[]): { subtotal: Cents; fee: Cents; total: Cents } {
  const subtotal = cart.reduce((sum, item) => sum + priceFor(item), 0);
  const fee = cart.reduce((sum, { name, years }) => sum + feeFor(name, years), 0);
  return { subtotal, fee, total: subtotal + fee };
}

export function addToCart(quote: DomainQuote): void {
  namecheap.set((s) => {
    if (s.cart.some(({ name }) => name === quote.name)) return;
    s.cart.push({
      name: quote.name,
      years: quote.minYears,
      autoRenew: true,
      privacy: true,
      firstCents: quote.priceCents,
      renewalCents: quote.renewalCents,
      minYears: quote.minYears,
      premium: quote.premium
    });
  });
}

export const removeFromCart = (name: string): void =>
  namecheap.set((s) => void (s.cart = s.cart.filter((item) => item.name !== name)));

export const changeItem = (
  name: string,
  patch: Partial<Pick<CartItem, 'years' | 'autoRenew' | 'privacy'>>
): void =>
  namecheap.set((s) => {
    const item = s.cart.find((i) => i.name === name);
    if (item) Object.assign(item, patch);
  });
