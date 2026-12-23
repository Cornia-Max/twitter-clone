import { clock } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { countryName } from './address';
import { itemsTotal } from './api-objects';
import { personaCard } from './cards';
import { completeSession, itemsLabel, linkByUrl, sessionForLink, successUrlOf } from './checkout';
import { saveMethod } from './customers';
import { sold } from './sold';
import { flows, paymentOf, stripe } from './state';
import type { BillingPrice, BillingService, Buyer, CheckoutPage } from '@/contracts/billing';
import type { Ms } from '@/contracts/common';
import type { Address, Payment, Price, Session, TestOutcome } from './types';

/** People of this world in front of a payment page, with a card of their own. */

const LINK = /^https:\/\/buy\.stripe\.com\//;

const sessionIn = (address: string): Session | undefined =>
  flows.get().sessions[/cs_(?:live|test)_\w+/.exec(address)?.[0] ?? ''];

export const intervalOf = (price: Pick<Price, 'interval'>): BillingPrice['interval'] =>
  price.interval === 'year' || price.interval === 'metered' || price.interval === 'one_time'
    ? price.interval
    : 'month';

export function checkoutPage(address: string): CheckoutPage | null {
  const link = LINK.test(address) ? linkByUrl(address) : undefined;
  const session = sessionIn(address);
  const target = link?.active ? link : session?.status === 'open' ? session : undefined;
  if (target) {
    const [item] = target.items;
    const price = stripe.get().prices[item?.priceId];
    return {
      live: target.live,
      name: itemsLabel(target.items),
      amountCents: session?.totalCents ?? itemsTotal(target.items),
      interval: price ? intervalOf(price) : 'one_time',
      priceId: price?.id
    };
  }
  const intent = /^pi_/.test(address) ? paymentOf(address) : undefined;
  if (!intent) return null;
  const { live, amountCents, description, invoiceId } = intent;
  const priceId = invoiceId ? flows.get().invoices[invoiceId]?.lines[0]?.priceId : undefined;
  const price = priceId ? stripe.get().prices[priceId] : undefined;
  const name = (price && stripe.get().products[price.productId]?.name) || description || 'Payment';
  return { live, name, amountCents, interval: price ? intervalOf(price) : 'one_time', priceId };
}

/** One card in twenty is refused at the first try; half of those people have another one. */
function luck(buyer: Buyer): { first?: TestOutcome; triesAgain: boolean } {
  const r = rng(`luck:${buyer.seed}`);
  return r.chance(0.05)
    ? {
        first: r.weighted([
          { item: 'insufficient_funds', weight: 45 },
          { item: 'declined', weight: 35 },
          { item: 'cvc', weight: 12 },
          { item: 'expired', weight: 8 }
        ] as const),
        triesAgain: r.chance(0.5)
      }
    : { triesAgain: false };
}

export const countryOf = (buyer: Pick<Buyer, 'seed' | 'country'>): string =>
  buyer.country ??
  rng(`country:${buyer.seed}`).weighted([
    { item: 'US', weight: 60 },
    { item: 'GB', weight: 9 },
    { item: 'CA', weight: 8 },
    { item: 'DE', weight: 7 },
    { item: 'AU', weight: 5 },
    { item: 'IN', weight: 5 },
    { item: 'NL', weight: 3 },
    { item: 'BR', weight: 3 }
  ]);

const cardOf = (buyer: Buyer, at: Ms): ReturnType<typeof personaCard> =>
  personaCard(buyer.seed, countryOf(buyer), new Date(at).getFullYear());

/** Where people live, by country: town, region, code. */
const TOWNS: Record<string, [string, string, string][]> = {
  US: [
    ['Columbus', 'OH', '43215'],
    ['Portland', 'OR', '97214'],
    ['Austin', 'TX', '78704'],
    ['Pittsburgh', 'PA', '15222'],
    ['Madison', 'WI', '53703'],
    ['Tucson', 'AZ', '85719'],
    ['Durham', 'NC', '27701'],
    ['Oakland', 'CA', '94610']
  ],
  GB: [
    ['Leeds', '', 'LS6 2AB'],
    ['Bristol', '', 'BS6 5JG'],
    ['Glasgow', '', 'G12 8QH']
  ],
  CA: [
    ['Toronto', 'ON', 'M6J 1H4'],
    ['Halifax', 'NS', 'B3K 3B2']
  ],
  DE: [
    ['Leipzig', '', '04275'],
    ['Köln', '', '50674']
  ],
  AU: [
    ['Melbourne', 'VIC', '3065'],
    ['Brisbane', 'QLD', '4101']
  ],
  IN: [
    ['Pune', 'MH', '411004'],
    ['Bengaluru', 'KA', '560038']
  ],
  NL: [['Utrecht', '', '3512 JC']],
  BR: [['Curitiba', 'PR', '80420-090']]
};
const STREETS: Record<string, string[]> = {
  DE: ['Lindenstraße', 'Gartenstraße', 'Schulstraße'],
  NL: ['Kerkstraat', 'Molenweg'],
  BR: ['Rua das Flores', 'Rua do Sol']
};
const ANY_STREET = [
  'Cedar Street',
  'Mill Road',
  'Park Avenue',
  'Church Street',
  'Hillside Road',
  'Station Road'
];

/** Everybody has one home and keeps it. */
export function addressOf(buyer: Pick<Buyer, 'seed' | 'country'>): Address {
  const country = countryOf(buyer);
  const r = rng(`home:${buyer.seed}`);
  const [city, state, zip] = r.pick(TOWNS[country] ?? [['', '', '']]);
  const street = r.pick(STREETS[country] ?? ANY_STREET);
  const number = r.int(2, 240);
  return {
    line1: STREETS[country] ? `${street} ${number}` : `${number} ${street}`,
    city,
    state,
    zip,
    country
  };
}

/** Who the customer is stays known, so that the same person writes, cancels or complains later. */
export function introduce(customerId: string | undefined, { seed, via }: Buyer): void {
  if (customerId)
    flows.set((s) => {
      const customer = s.customers[customerId];
      if (customer) Object.assign(customer, { seed: customer.seed ?? seed, via: customer.via ?? via });
    });
}

export function payAt(
  address: string,
  buyer: Buyer,
  at: Ms
): ReturnType<BillingService['pay']> & { payment?: Payment } {
  const link = LINK.test(address) ? linkByUrl(address) : undefined;
  const session = link?.active ? sessionForLink(link) : sessionIn(address);
  const refuse = (message: string, declined = false): ReturnType<BillingService['pay']> => ({
    ok: false,
    amountCents: 0,
    message,
    declined
  });
  if (!session) return refuse('The page you were looking for could not be found.');
  if (!session.live)
    return refuse('Your card was declined. Your request was in test mode, but used a non test card.');
  const payer = {
    name: buyer.name,
    email: buyer.email,
    country: countryOf(buyer),
    card: cardOf(buyer, at),
    ...(session.shipsTo && { shipping: { name: buyer.name, address: addressOf(buyer) } }),
    at
  };
  if (session.shipsTo && !session.shipsTo.includes(payer.country))
    return refuse(`This shop does not send to ${countryName(payer.country)}.`);
  const { first, triesAgain } = luck(buyer);
  if (first) {
    const { ok, payment } = completeSession(session.id, { ...payer, outcome: first });
    introduce(payment?.customerId, buyer);
    if (!ok && !triesAgain) return refuse(payment?.failure?.message ?? 'Your card was declined.', !!payment);
  }
  const result = completeSession(session.id, payer);
  introduce(result.ok ? result.session.customerId : result.payment?.customerId, buyer);
  if (!result.ok) return refuse(result.message, !!result.payment);
  return {
    ok: true,
    amountCents: result.payment?.amountCents ?? 0,
    returnUrl: successUrlOf(result.session),
    payment: result.payment
  };
}

export const pay: BillingService['pay'] = (address, buyer, at) => {
  const { payment, ...result } = payAt(address, buyer, at);
  if (payment)
    sold([payment], {
      count: 1,
      totalCents: payment.amountCents,
      description: payment.description,
      ref: `pay:${payment.id}`,
      at
    });
  return result;
};

export function giveCard(buyer: Buyer): string {
  const { first, triesAgain } = luck(buyer);
  return saveMethod(true, {
    card: cardOf(buyer, clock.now()),
    name: buyer.name,
    email: buyer.email,
    outcome: first && !triesAgain ? first : undefined
  }).id;
}
