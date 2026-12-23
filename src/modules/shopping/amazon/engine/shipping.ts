import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { hash, rng } from '@/kernel/rng';
import { atHour, localDate } from '../../shared/zone';
import { isDeliveryHoliday } from './sales';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { Address, Parcel, Product, Speed, Stage, TrackingEvent } from './types';

/** Countries with their own shop and their own warehouses. Everywhere else parcels come from abroad. */
const DOMESTIC = new Set(
  'US CA MX BR GB IE DE AT FR IT ES NL BE SE PL TR AE SA EG IN JP AU SG ZA'.split(' ')
);
export const hasWarehouses = (countryCode: string): boolean => DOMESTIC.has(countryCode.toUpperCase());

/** Who comes for a return, and what has to be done for it. Things that go over a border need a paper on the box. */
export const collection = (countryCode: string): { by: string; todo: string } =>
  hasWarehouses(countryCode)
    ? { by: 'UPS', todo: 'No box or label needed.' }
    : {
        by: 'DHL Express',
        todo: 'Pack it in the original box. The driver brings the label and the customs form.'
      };

export interface DeliveryOption {
  speed: Speed;
  /** Window it arrives in. */
  promise: [Ms, Ms];
  cents: Cents;
  /** 'FREE Prime delivery', 'Standard delivery' */
  label: string;
  prime?: boolean;
}

const FREE_FROM: Cents = 35_00;
const SAME_DAY_FROM: Cents = 25_00;

/** The next day a van comes: not on the big holidays, and pallets only from Monday to Friday. */
function deliveryDay(at: Ms, days: number, weekdaysOnly = false): number {
  for (let day = days; ; day++) {
    const noon = atHour(at, day, 12);
    const { weekday } = localDate(noon);
    if (!isDeliveryHoliday(noon) && !(weekdaysOnly && (weekday === 0 || weekday === 6))) return day;
  }
}

/** What the shop sends for free on its own account: two days at home, five over a border. */
export const freeOption = (
  at: Ms,
  countryCode: string,
  product: Pick<Product, 'freight'>
): Pick<DeliveryOption, 'speed' | 'promise'> => {
  const abroad = !hasWarehouses(countryCode);
  const day = deliveryDay(at, abroad ? 5 : product.freight ? 6 : 2, product.freight);
  return {
    speed: abroad ? 'global' : product.freight ? 'freight' : 'two_day',
    promise: [atHour(at, day, 8), atHour(at, day, 20)]
  };
};

export interface ShipmentFacts {
  products: { product: Product; quantity: number }[];
  /** Of everything in the order that comes from Amazon itself. */
  subtotalCents: Cents;
  countryCode: string;
  prime: boolean;
  at: Ms;
}

const fast = (product: Product): boolean => hash(`fast:${product.id}`) % 100 < 45;

/** How this parcel can come, fastest first. The first free one is what most people take. */
export function deliveryOptions({
  products,
  subtotalCents,
  countryCode,
  prime,
  at
}: ShipmentFacts): DeliveryOption[] {
  const kg = products.reduce((sum, { product, quantity }) => sum + product.kg * quantity, 0);
  const cents = products.reduce((sum, { product, quantity }) => sum + product.cents * quantity, 0);
  const window = (days: number, from: number, to: number, weekdays = false): [Ms, Ms] => {
    const day = deliveryDay(at, days, weekdays);
    return [atHour(at, day, from), atHour(at, day, to)];
  };

  if (!hasWarehouses(countryCode)) {
    const fee = Math.round(1299 + kg * 650);
    return [
      {
        speed: 'global',
        promise: window(5, 9, 20),
        cents: Math.round(fee * 1.7),
        label: 'AmazonGlobal Expedited Shipping'
      },
      { speed: 'standard', promise: window(11, 9, 20), cents: fee, label: 'AmazonGlobal Standard Shipping' }
    ];
  }
  if (products.some(({ product }) => product.freight)) {
    const days = 6 + (hash(products[0].product.id) % 5);
    return [
      {
        speed: 'freight',
        promise: window(days, 8, 17, true),
        cents: Math.round(14_900 + kg * 140),
        label: 'Freight delivery with lift gate'
      }
    ];
  }
  if (products.some(({ product }) => !product.fulfilled)) {
    const days = 3 + (hash(products[0].product.id) % 4);
    const free = cents >= 100_00;
    return [
      {
        speed: 'one_day',
        promise: window(2, 9, 20, true),
        cents: 2499 + Math.round(kg * 300),
        label: 'Expedited delivery'
      },
      {
        speed: 'standard',
        promise: window(days, 9, 20, true),
        cents: free ? 0 : 699,
        label: free ? 'FREE delivery' : 'Standard delivery'
      }
    ];
  }

  const { hour } = localDate(at);
  const heavy = kg > 23;
  const options: DeliveryOption[] = [];
  const add = (speed: Speed, promise: [Ms, Ms], member: Cents, others: Cents | null): void => {
    const fee = prime ? member : others;
    if (fee === null) return;
    options.push({
      speed,
      promise,
      cents: fee,
      label:
        fee === 0
          ? prime
            ? 'FREE Prime delivery'
            : 'FREE delivery'
          : prime
            ? 'Prime delivery'
            : 'Paid delivery',
      ...(prime && { prime: true })
    });
  };
  if (!heavy && products.every(({ product }) => fast(product))) {
    if (hour < 12) add('same_day', window(0, 17, 22), subtotalCents >= SAME_DAY_FROM ? 0 : 299, 1298);
    else add('overnight', window(1, 4, 8), subtotalCents >= SAME_DAY_FROM ? 0 : 299, 1298);
  }
  if (!heavy) add('one_day', window(hour < 20 ? 1 : 2, 8, 22), 0, 999);
  if (heavy) add('two_day', window(2, 8, 20), 0, 1999);
  if (prime) add('two_day', window(heavy ? 4 : 3, 8, 22), 0, null);
  else add('standard', window(5, 8, 20), 0, subtotalCents >= FREE_FROM ? 0 : heavy ? 1499 : 699);
  // Around a holiday two speeds can end on the same day; nobody would pay for the faster one then.
  return options.filter(
    (option, i) =>
      !options.some((o, j) => j > i && o.promise[1] <= option.promise[1] && o.cents <= option.cents)
  );
}

const CARRIER: Partial<Record<Speed, string>> = { freight: 'Estes Express Lines', global: 'DHL Express' };

const digits = (seed: string, count: number): string => {
  const r = rng(seed);
  return Array.from({ length: count }, () => r.int(0, 9)).join('');
};

const HUBS: Record<string, string[]> = {
  US: [
    'Hebron, KY',
    'Ontario, CA',
    'Dallas, TX',
    'Allentown, PA',
    'Joliet, IL',
    'Phoenix, AZ',
    'Atlanta, GA'
  ],
  CA: ['Brampton, ON', 'Delta, BC'],
  GB: ['Coalville', 'Dunstable', 'Doncaster'],
  DE: ['Bad Hersfeld', 'Leipzig', 'Dortmund'],
  FR: ['Lauwin-Planque', 'Saran'],
  IN: ['Hyderabad', 'Bhiwandi'],
  JP: ['Kawasaki', 'Osaka']
};

/** Everything that will happen to a parcel, decided when it is ordered. What gets in the way is added later as delays. */
export function planParcel(input: {
  id: Id;
  lines: number[];
  at: Ms;
  option: Pick<DeliveryOption, 'speed' | 'promise'>;
  address: Pick<Address, 'city' | 'region' | 'countryCode'>;
  products: Product[];
}): Parcel {
  const { id, lines, at, option, address, products } = input;
  const { speed, promise } = option;
  const r = rng(`parcel:${id}`);
  const domestic = hasWarehouses(address.countryCode);
  const own =
    domestic && products.every(({ fulfilled }) => fulfilled) && speed !== 'global' && speed !== 'freight';
  const carrier =
    CARRIER[speed] ??
    (own ? 'Amazon Logistics' : r.pick(domestic ? ['UPS', 'FedEx', 'USPS'] : ['Aramex', 'DHL eCommerce']));
  const tracking =
    carrier === 'UPS'
      ? `1Z${digits(`${id}a`, 16)}`
      : carrier === 'Amazon Logistics'
        ? `TBA${digits(id, 12)}`
        : digits(id, 12);
  const hub = r.pick(HUBS[address.countryCode] ?? HUBS.US);
  const near = [...new Set([address.city, address.region])].filter(Boolean).join(', ');

  const delivered = Math.round(promise[0] + (promise[1] - promise[0]) * r.float(0.25, 0.92));
  const slot = speed === 'overnight' ? 1.2 * HOUR : speed === 'same_day' ? 2.2 * HOUR : r.float(3, 6) * HOUR;
  const out = Math.max(at + 0.55 * (delivered - at), delivered - slot);
  const span = out - at;
  // Shops need a day or two to pack, warehouses a few hours.
  const packed = at + span * (own ? r.float(0.18, 0.34) : r.float(0.3, 0.45));
  const events: TrackingEvent[] = [{ at, stage: 'ordered', text: 'Ordered' }];
  const push = (time: Ms, stage: Stage, text: string, place?: string): void =>
    void events.push({ at: Math.round(time / MINUTE) * MINUTE, stage, text, ...(place && { place }) });
  if (speed === 'freight') {
    push(packed, 'shipped', 'Picked up by the freight carrier', hub);
    push(at + span * 0.6, 'shipped', 'Arrived at terminal', hub);
    push(
      at + span * 0.82,
      'shipped',
      'Arrived at destination terminal. The carrier will call before delivery',
      near
    );
  } else if (!domestic || speed === 'global') {
    push(packed, 'shipped', 'Package left the seller facility', hub);
    push(at + span * 0.5, 'shipped', 'Departed origin country', 'Cincinnati, OH');
    push(at + span * 0.72, 'shipped', 'Import scan. Clearance completed', near);
  } else {
    push(packed, 'shipped', own ? 'Package left an Amazon facility' : 'Carrier picked up the package', hub);
    if (span > 14 * HOUR) push(at + span * 0.66, 'shipped', 'Package arrived at a carrier facility', near);
  }
  push(out, 'out', 'Out for delivery', near);
  const spot = r.pick(PLACES);
  push(delivered, 'delivered', deliveredText(speed, spot), near);
  const fate = r.next();
  const outside = speed !== 'freight' && spot !== 'mailroom' && spot !== 'resident';
  return {
    id,
    lines,
    speed,
    carrier,
    tracking,
    promise,
    events,
    delays: [],
    ...(speed !== 'freight' && fate < 0.006 && { fate: 'lost' as const }),
    ...(fate >= 0.006 && fate < 0.018 && { fate: 'damaged' as const }),
    ...(outside && fate >= 0.018 && fate < 0.036 && { fate: 'stolen' as const })
  };
}

const PLACES = ['front door', 'porch', 'mailroom', 'resident', 'side door'];
const deliveredText = (speed: Speed, place: string): string =>
  speed === 'freight'
    ? 'Delivered to the curb on a pallet and signed for'
    : place === 'resident'
      ? 'Package was handed to a resident'
      : `Package was left near the ${place}`;

/** Plan and reality put together: what a delay hits, it moves. Oldest first. */
export function timeline(parcel: Parcel): (TrackingEvent & { delay?: boolean })[] {
  let events: (TrackingEvent & { delay?: boolean })[] = parcel.events.map((event) => ({ ...event }));
  for (const { at, ms, reason } of [...parcel.delays].sort((a, b) => a.at - b.at)) {
    const reached = events.findLast((event) => event.at <= at);
    events = events.map((event) => (event.at > at ? { ...event, at: event.at + ms } : event));
    const index = events.findIndex((event) => event.at > at);
    if (index < 0) break;
    events.splice(index, 0, { at, stage: reached?.stage ?? 'ordered', text: reason, delay: true });
  }
  if (parcel.fate === 'lost') {
    const shipped = events.findIndex(({ stage, delay }) => stage === 'shipped' && !delay);
    return events.slice(0, shipped + 1);
  }
  return events;
}

export const delayOf = (parcel: Parcel): Ms => parcel.delays.reduce((sum, { ms }) => sum + ms, 0);

/** The window the customer is told now. */
export const expected = (parcel: Parcel): [Ms, Ms] => {
  const ms = delayOf(parcel);
  return [parcel.promise[0] + ms, parcel.promise[1] + ms];
};

export interface ParcelStatus {
  stage: Stage | 'canceled' | 'lost';
  /** Newest first, up to now. */
  history: (TrackingEvent & { delay?: boolean })[];
  late: boolean;
  deliveredAt?: Ms;
  window: [Ms, Ms];
}

export function parcelStatus(parcel: Parcel, now: Ms): ParcelStatus {
  const window = expected(parcel);
  if (parcel.canceledAt) return { stage: 'canceled', history: [], late: false, window };
  const history = timeline(parcel)
    .filter(({ at }) => at <= now)
    .reverse();
  const stage = history[0]?.stage ?? 'ordered';
  // Nobody admits it on the first day.
  if (parcel.fate === 'lost' && now > window[1] + DAY) return { stage: 'lost', history, late: true, window };
  const delivered = history.find((event) => event.stage === 'delivered');
  return {
    stage,
    history,
    late: !delivered && (delayOf(parcel) > 0 || now > window[1]),
    ...(delivered && { deliveredAt: delivered.at }),
    window
  };
}

/** When something about it changes next. */
export const nextEvent = (parcel: Parcel, after: Ms): TrackingEvent | undefined =>
  parcel.canceledAt ? undefined : timeline(parcel).find(({ at, delay }) => at > after && !delay);
