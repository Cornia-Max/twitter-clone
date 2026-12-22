import { provide } from '@/kernel/services';
import { checkoutPage, giveCard, intervalOf, pay } from './buyers';
import { collect } from './collect';
import { comeToBuy, isFromSite } from './shops';
import { flows, getMerchant, linkUrl, stripe } from './state';
import type { BillingService } from '@/contracts/billing';
import type { Id } from '@/contracts/common';

/** Hosts whose code made a session for a price. */
function sites(): Map<Id, string[]> {
  const found = new Map<Id, Set<string>>();
  for (const { live, successUrl, items } of Object.values(flows.get().sessions)) {
    const host = live && successUrl ? /^https:\/\/([^/?#]+)/.exec(successUrl)?.[1] : undefined;
    if (host)
      for (const { priceId } of items) found.set(priceId, (found.get(priceId) ?? new Set()).add(host));
  }
  return new Map([...found].map(([id, hosts]) => [id, [...hosts]]));
}

const billing: BillingService = {
  ready: () => {
    const merchant = getMerchant();
    return merchant?.status === 'active' && !merchant.hold?.charges;
  },
  products: () => {
    const { products, prices } = stripe.get();
    const soldAt = sites();
    return Object.values(products)
      .filter(({ live }) => live)
      .map(({ id, name, description, active }) => ({
        id,
        name,
        description,
        active,
        prices: Object.values(prices)
          .filter((p) => p.productId === id && p.active)
          .map((p) => ({
            id: p.id,
            amountCents: p.amountCents,
            interval: intervalOf(p),
            soldAt: soldAt.get(p.id)
          }))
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
  checkout: checkoutPage,
  pay,
  cardOf: giveCard,
  collect: (sale) => {
    if (!isFromSite(sale.ref)) return collect(sale);
    comeToBuy(sale);
    return false;
  }
};

export const provideBilling = (): void => provide('billing', billing);
