import { provide } from '@/kernel/services';
import { collect } from './collect';
import { getMerchant, linkUrl, stripe } from './state';
import type { BillingPrice, BillingService } from '@/contracts/billing';
import type { Price } from './types';

const intervalOf = (price: Price): BillingPrice['interval'] =>
  price.interval === 'year' || price.interval === 'metered' || price.interval === 'one_time'
    ? price.interval
    : 'month';

const billing: BillingService = {
  ready: () => {
    const merchant = getMerchant();
    return merchant?.status === 'active' && !merchant.hold?.charges;
  },
  products: () => {
    const { products, prices } = stripe.get();
    return Object.values(products)
      .filter(({ live }) => live)
      .map(({ id, name, description, active }) => ({
        id,
        name,
        description,
        active,
        prices: Object.values(prices)
          .filter((p) => p.productId === id && p.active)
          .map((p) => ({ id: p.id, amountCents: p.amountCents, interval: intervalOf(p) }))
      }));
  },
  paymentLinks: () => {
    const { links, prices } = stripe.get();
    return Object.values(links)
      .filter(({ live }) => live)
      .map((link) => ({
        id: link.id,
        url: linkUrl(link),
        productId: prices[link.items[0]?.priceId]?.productId ?? '',
        priceId: link.items[0]?.priceId ?? '',
        active: link.active
      }));
  },
  collect
};

export const provideBilling = (): void => provide('billing', billing);
