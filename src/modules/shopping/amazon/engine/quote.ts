import { clock } from '@/kernel/clock';
import { priceOf, stockOf, unitCents } from './pricing';
import { isPrime } from './prime';
import { productById } from './products';
import { deliveryOptions } from './shipping';
import { amazon } from './state';
import { importFees, salesTax } from './tax';
import type { Cents, Ms } from '@/contracts/common';
import type { Address, CartLine, Product, Speed } from './types';
import type { DeliveryOption } from './shipping';

export interface QuoteLine {
  line: CartLine;
  product: Product;
  unitCents: Cents;
  /** Not enough pieces left. */
  short?: number;
}

export interface QuoteParcel {
  key: string;
  seller: string;
  lines: QuoteLine[];
  options: DeliveryOption[];
  chosen: DeliveryOption;
}

export interface Quote {
  parcels: QuoteParcel[];
  itemsCents: Cents;
  /** What delivery would cost before anything free. */
  shippingCents: Cents;
  taxCents: Cents;
  importCents: Cents;
  totalCents: Cents;
  prime: boolean;
  at: Ms;
}

export const isBusiness = (): boolean => amazon.get().business?.status === 'approved';

/** One parcel per seller, and one per pallet: they do not wait for each other. */
function groups(lines: QuoteLine[]): Map<string, QuoteLine[]> {
  const all = new Map<string, QuoteLine[]>();
  for (const line of lines) {
    const { product } = line;
    const key = product.freight ? `freight:${product.id}` : product.fulfilled ? 'amazon' : product.seller;
    all.set(key, [...(all.get(key) ?? []), line]);
  }
  return all;
}

/** Everything the checkout needs to know, worked out from prices and calendars of this moment. */
export function quote(
  lines: CartLine[],
  address: Pick<Address, 'countryCode' | 'region'>,
  speeds: Record<string, Speed> = {},
  { at = clock.now(), prime = isPrime(at), business = isBusiness() } = {}
): Quote {
  const priced = lines.flatMap((line): QuoteLine[] => {
    const product = productById(line.productId);
    if (!product) return [];
    const { left } = stockOf(product, at);
    return [
      {
        line,
        product,
        unitCents: unitCents(product, { at, choice: line.choice, quantity: line.quantity, prime, business }),
        ...(left < line.quantity && { short: left })
      }
    ];
  });
  const sum = (some: QuoteLine[]): Cents =>
    some.reduce((total, { unitCents: unit, line }) => total + unit * line.quantity, 0);
  const parcels = [...groups(priced)].map(([key, some]): QuoteParcel => {
    const options = deliveryOptions({
      products: some.map(({ product, line }) => ({ product, quantity: line.quantity })),
      subtotalCents: sum(some),
      countryCode: address.countryCode,
      prime,
      at
    });
    const usual = options.find(({ cents }) => cents === 0) ?? options[options.length - 1];
    return {
      key,
      seller: some[0].product.fulfilled ? 'Amazon.com' : some[0].product.seller,
      lines: some,
      options,
      chosen: options.find(({ speed }) => speed === speeds[key]) ?? usual
    };
  });
  const itemsCents = sum(priced);
  const shippingCents = parcels.reduce((total, { chosen }) => total + chosen.cents, 0);
  const taxCents = salesTax(itemsCents, address);
  const importCents = importFees(
    priced.map(({ product, unitCents: unit, line }) => ({
      dept: product.dept,
      cents: unit * line.quantity
    })),
    shippingCents,
    address.countryCode
  );
  return {
    parcels,
    itemsCents,
    shippingCents,
    taxCents,
    importCents,
    totalCents: itemsCents + shippingCents + taxCents + importCents,
    prime,
    at
  };
}

/** The delivery promise on a product page: the fastest free way, and the fastest at all. */
export function promiseFor(
  product: Product,
  address: Pick<Address, 'countryCode'> | null,
  { at = clock.now(), prime = isPrime(at), quantity = 1 } = {}
): { free?: DeliveryOption; usual: DeliveryOption; fastest: DeliveryOption; member?: DeliveryOption } {
  const subtotalCents = priceOf(product, at).cents * quantity;
  const facts = {
    products: [{ product, quantity }],
    subtotalCents,
    countryCode: address?.countryCode ?? 'US',
    at
  };
  const options = deliveryOptions({ ...facts, prime });
  const member = prime
    ? undefined
    : deliveryOptions({ ...facts, prime: true }).find(({ cents }) => cents === 0);
  const free = options.find(({ cents }) => cents === 0);
  return {
    free,
    usual: free ?? options.reduce((best, option) => (option.cents < best.cents ? option : best)),
    fastest: options[0],
    ...(product.fulfilled && !product.freight && member && { member })
  };
}
