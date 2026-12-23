import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { currentAccount } from '@/world/accounts';
import { noteAbout } from '@/world/actors';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { grantPowers } from '@/world/powers';
import { listenForBusiness } from './business';
import { currentAddress } from './cart';
import { startClaims } from './claims';
import { watchTheDoor } from './door';
import { listenToPrime, tellDelayed } from './messages';
import { advanceParcel, delayParcels, follow } from './orders';
import { priceOf, stockOf } from './pricing';
import { productById, shortTitle } from './products';
import { listenForReturns } from './returns';
import { checkReviews } from './reviews';
import { freeOption, planParcel } from './shipping';
import { amazon } from './state';
import { startSupport } from './support';
import type { Hazard } from '@/contracts/compute';
import type { Actor } from '@/contracts/actors';
import type { Unsubscribe } from '@/contracts/common';
import type { StoredOrder } from './orders';
import type { Product } from './types';

/** What keeps vans in the depot, and for how long after it is over. */
const BLOCKS: Partial<Record<Hazard['kind'], string>> = {
  hurricane: 'A hurricane has stopped deliveries in your area',
  storm: 'Severe weather is slowing deliveries in your area',
  flood: 'Flooding has closed roads in your area',
  winter_storm: 'A winter storm is slowing deliveries in your area',
  wildfire: 'A wildfire has closed roads in your area',
  earthquake: 'An earthquake has interrupted deliveries in your area'
};

export function onHazard(hazard: Hazard): void {
  const reason = BLOCKS[hazard.kind];
  if (!reason || hazard.regionId !== 'home' || hazard.severity === 'minor' || hazard.severity === 'moderate')
    return;
  const until = (hazard.endsAt ?? hazard.startsAt + DAY) + DAY / 3;
  const hit = delayParcels(reason, hazard.startsAt, until, hazard.id);
  if (!hit) return;
  for (const order of amazon.get().orders)
    for (const parcel of order.parcels)
      if (parcel.delays.some(({ hazardId }) => hazardId === hazard.id))
        tellDelayed(order, parcel, reason, Math.max(hazard.startsAt, order.at));
}

/** Orders placed in the middle of a storm wait like all the others. */
const meetHazards = (): void =>
  tryService('compute')?.hazards({ regionId: 'home', active: true }).forEach(onHazard);

/** Things on a public list that a friend can afford. */
function giftIdeas(actor: Actor): Product[] {
  const most = 25_00 + actor.traits.generosity * 120_00;
  return amazon
    .get()
    .lists.filter((list) => list.public)
    .flatMap(({ items }) => items.flatMap(({ productId }) => productById(productId) ?? []))
    .filter((product) => !product.freight && priceOf(product).cents <= most && stockOf(product).left > 0)
    .slice(0, 4);
}

function sendGift(actor: Actor, product: Product, message: string, at: number): string {
  const address = currentAddress();
  const account = currentAccount('amazon');
  if (!address || !account) return '';
  const id = `114-${String(Math.floor(at / 1000) % 1e7).padStart(7, '0')}-${String(at % 1e7).padStart(7, '0')}`;
  const parcel = planParcel({
    id: `${id}-1`,
    lines: [0],
    at,
    option: freeOption(at, address.countryCode, product),
    address,
    products: [product]
  });
  delete parcel.fate;
  const order: StoredOrder = {
    id,
    token: newId('gift'),
    accountId: account.id,
    at,
    address,
    lines: [
      {
        productId: product.id,
        title: product.title,
        category: product.crumbs.at(-1) ?? product.dept,
        choice: [],
        quantity: 1,
        unitCents: priceOf(product, at).cents,
        seller: product.seller,
        ...(product.skuId && { skuId: product.skuId }),
        gone: 0
      }
    ],
    parcels: [parcel],
    itemsCents: 0,
    shippingCents: 0,
    taxCents: 0,
    importCents: 0,
    giftCents: 0,
    chargedCents: 0,
    source: null,
    paidWith: `Gift from ${actor.name}`,
    refundedCents: 0,
    returns: [],
    gift: true,
    from: { actorId: actor.id, name: actor.name, message }
  };
  amazon.set((s) => {
    s.orders.unshift(order);
    for (const list of s.lists) list.items = list.items.filter(({ productId }) => productId !== product.id);
  });
  follow(id, parcel, at);
  noteAbout(actor.id, `Sent ${playerName()} a gift from their wish list: ${shortTitle(product.title)}`, 2, 4);
  return `${actor.name} bought ${shortTitle(product.title)} (${usd(priceOf(product, at).cents)}) from ${playerName()}'s wish list on Amazon as a gift.`;
}

export const startAmazon = (): Unsubscribe[] => [
  ...startSupport(),
  listenForReturns(),
  watchTheDoor(),
  startClaims(),
  checkReviews(),
  listenForBusiness(),
  listenToPrime(),
  onTask('shopping.parcel', ({ orderId, parcelId }, { at }) => advanceParcel(orderId, parcelId, at)),
  bus.on('hazard.started', onHazard),
  bus.on('order.placed', meetHazards),
  grantPowers('shopping.gifts', (actor) => {
    if (actor.kind !== 'persona' || actor.relation.sentiment < 45 || actor.relation.familiarity < 25)
      return [];
    const ideas = giftIdeas(actor);
    if (!ideas.length) return [];
    return [
      {
        id: 'gift_from_wish_list',
        when: 'alone' as const,
        weight: 0.4,
        what: `Buys the player something from their public Amazon wish list, with their own money, when they feel like it: ${ideas.map((p, i) => `${i + 1} = ${shortTitle(p.title)} (${usd(priceOf(p).cents)})`).join('; ')}. amount is the number, text the words on the card.`,
        allow: ({ amount = 1 }) => !!ideas[amount - 1] || 'Not on the list.',
        run: ({ amount = 1, text = '' }, moment) =>
          sendGift(actor, ideas[amount - 1] ?? ideas[0], text.slice(0, 240), moment?.at ?? clock.now())
      }
    ];
  })
];
