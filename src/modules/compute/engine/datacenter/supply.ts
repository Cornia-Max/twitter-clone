import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { hash, rng } from '@/kernel/rng';
import { sheetOf } from '@/world/companies';
import { tryService } from '@/kernel/services';
import { charge, credit, money, usd } from '@/world/money';
import { mustSku, skuById, skuByName } from '../catalog';
import { alert, day, mails } from '../mail';
import { dc } from '../state';
import { onPlan, plan, simNow, sync } from '../sim';
import { modelById, PARTS } from './hardware';
import { regionById } from '../regions';
import { siteById } from './sites';
import type {} from '@/contracts/government';
import type { HardwareOrder, HardwareQuote, StockItem } from '@/contracts/compute';
import type { DeliveredOrder } from '@/contracts/system';
import type {} from '@/modules/shopping/amazon/engine/orders';
import type { PaySource } from '@/contracts/money';
import type { Cents, Id, Ms } from '@/contracts/common';

declare module '../sim' {
  interface Plans {
    'quote.ready': { quoteId: Id };
    'order.ship': { orderId: Id; attempt: number };
    'order.arrive': { orderId: Id };
    'spares.arrive': { siteId: Id; item: Omit<StockItem, 'id' | 'receivedAt'> };
    'resale.pay': { to: Id; amountCents: Cents; title: string };
  }
}

type Result = { ok: boolean; message?: string };
/** What the state takes on hardware that is delivered there: its own rate, and in the US an average of the states. */
export function salesTaxAt(regionId: string): { name: string; rate: number } {
  const country = regionById(regionId)?.countryCode ?? 'US';
  const own = country === 'US' ? undefined : sheetOf(country)?.sales;
  return own
    ? { name: own.name, rate: own.rate }
    : { name: 'Sales tax', rate: country === 'US' ? 0.0725 : 0 };
}

/** Next moment a sales desk or a contractor is at work: weekdays, nine to five where they sit (Pacific time if unsaid). */
export function nextOfficeHour(from: Ms, workMs: Ms, regionId?: string): Ms {
  const lon = regionId ? regionById(regionId)?.lon : undefined;
  const offset = lon === undefined ? -8 : Math.round(lon / 15);
  let at = from + workMs;
  for (let i = 0; i < 24 * 5; i++) {
    const local = new Date(at + offset * HOUR);
    const hour = local.getUTCHours();
    if (![0, 6].includes(local.getUTCDay()) && hour >= 9 && hour < 17) return at;
    // Whatever is unfinished in the evening is done first thing in the morning.
    at = Math.floor(at / HOUR) * HOUR + HOUR + (hash(String(from)) % 40) * MINUTE;
  }
  return at;
}

export function requestQuote(input: {
  siteId: Id;
  items: { modelId: string; quantity: number }[];
}): HardwareQuote {
  sync();
  const site = siteById(input.siteId);
  const items = input.items.flatMap(({ modelId, quantity }) => {
    const model = modelById(modelId);
    const count = Math.min(200, Math.floor(quantity));
    return model && count > 0 ? [{ model, count }] : [];
  });
  if (!site || !items.length) throw new Error('A quote needs a site and at least one system.');
  const at = simNow();
  const id = newId('quote');
  const r = rng(id);
  const shop = items.every(({ model }) => model.vendor === 'Custom' || model.vendor === 'Used');
  // What a government puts on machines, or takes off, is in the price before anybody haggles.
  const land = regionById(site.regionId)?.countryCode ?? 'US';
  const tariffs = tryService('government');
  const acts = tariffs?.rules('hardware', land) ?? [];
  const lines = items.map(({ model, count }) => {
    // Volume discount in steps, as distributors give it.
    const unitCents = Math.round(
      model.priceCents *
        (count >= 32 ? 0.94 : count >= 8 ? 0.965 : 1) *
        (tariffs?.factor('hardware', land) ?? 1)
    );
    return {
      modelId: model.id,
      name: model.name,
      quantity: count,
      unitCents,
      amountCents: unitCents * count
    };
  });
  const goods = lines.reduce((sum, l) => sum + l.amountCents, 0);
  const units = items.reduce((sum, { count }) => sum + count, 0);
  const shippingCents = Math.round(shop ? units * 14_500 : goods * 0.006 + units * 38_000);
  const taxCents = Math.round(goods * salesTaxAt(site.regionId).rate);
  const quote: HardwareQuote = {
    id,
    number: `Q-${100_000 + (hash(id) % 900_000)}`,
    at,
    readyAt: shop ? at + r.int(1, 3) * MINUTE : nextOfficeHour(at, r.float(0.6, 3.5) * HOUR, site.regionId),
    validUntil: at + 30 * DAY,
    siteId: site.id,
    status: 'requested',
    vendor: shop ? 'Refurb & Custom Systems' : 'Enterprise Distribution',
    lines,
    shippingCents,
    taxCents,
    totalCents: goods + shippingCents + taxCents,
    depositShare: shop ? 1 : 0.5,
    leadDays: Math.max(...items.map(({ model }) => r.int(...model.leadDays))),
    ...(acts.length && {
      duty: acts
        .map(({ title, percent }) => `${percent > 0 ? '+' : ''}${Math.round(percent * 10) / 10}% ${title}`)
        .join('; ')
    })
  };
  dc.set((s) => void (s.quotes[id] = quote));
  plan('quote.ready', { quoteId: id }, quote.readyAt, `quote:${id}`);
  return quote;
}
onPlan('quote.ready', ({ quoteId }) => {
  dc.set((s) => {
    if (s.quotes[quoteId]) s.quotes[quoteId].status = 'open';
  });
  const quote = dc.get().quotes[quoteId];
  if (!quote) return;
  mails.quote(quote);
  alert({
    from: 'datacenter',
    title: `Quote ${quote.number} is ready`,
    body: `${usd(quote.totalCents)}, ${quote.leadDays} days lead time`,
    path: `/site/${quote.siteId}`
  });
});

export function order(
  quoteId: Id,
  source: PaySource
): { ok: true; order: HardwareOrder } | { ok: false; message: string } {
  sync();
  const quote = dc.get().quotes[quoteId];
  const at = simNow();
  if (!quote) return { ok: false, message: 'Quote not found.' };
  if (quote.status === 'requested') return { ok: false, message: 'The sales desk has not answered yet.' };
  if (quote.status !== 'open' || at > quote.validUntil) {
    dc.set((s) => void (s.quotes[quoteId].status = quote.status === 'ordered' ? 'ordered' : 'expired'));
    return { ok: false, message: 'This quote is no longer valid. Request a new one.' };
  }
  const id = newId('hw');
  const due = Math.round(quote.totalCents * quote.depositShare);
  const paid = charge({
    source,
    amountCents: due,
    merchant: quote.vendor,
    memo: `Quote ${quote.number}`,
    category: 'hardware',
    ref: `hwo:${id}`,
    at
  });
  if (!paid.ok) return { ok: false, message: paid.message };
  const transit = quote.depositShare < 1 ? 5 * DAY : 2 * DAY;
  const arrivesAt = at + quote.leadDays * DAY;
  const entry: HardwareOrder = {
    id,
    quoteId,
    number: `SO-${100_000 + (hash(id) % 900_000)}`,
    siteId: quote.siteId,
    vendor: quote.vendor,
    placedAt: at,
    shipsAt: Math.max(at + DAY, arrivesAt - transit),
    arrivesAt: Math.max(arrivesAt, at + DAY + transit),
    lines: quote.lines,
    totalCents: quote.totalCents,
    paidCents: due,
    status: 'in_production'
  };
  dc.set((s) => {
    s.quotes[quoteId].status = 'ordered';
    s.orders[id] = entry;
    s.sites[quote.siteId].payWith ??= source;
  });
  dc.set((s) => void (s.orderSource[id] = source));
  plan('order.ship', { orderId: id, attempt: 0 }, entry.shipsAt, `ship:${id}`);
  mails.order(entry, `Order confirmation ${entry.number}`, [
    'Your order is confirmed.',
    [
      ...entry.lines.map((l): [string, string] => [`${l.quantity} x ${l.name}`, usd(l.amountCents)]),
      ['Paid today', usd(due)],
      ...(due < entry.totalCents
        ? [['Due before shipment', usd(entry.totalCents - due)] as [string, string]]
        : []),
      ['Estimated delivery', day(entry.arrivesAt)]
    ]
  ]);
  return { ok: true, order: entry };
}

onPlan('order.ship', ({ orderId, attempt }, at) => {
  const entry = dc.get().orders[orderId];
  if (!entry || entry.status === 'canceled') return;
  const due = entry.totalCents - entry.paidCents;
  if (due > 0) {
    const source = dc.get().orderSource[orderId] ?? siteById(entry.siteId)?.payWith;
    const paid = source
      ? charge({
          source,
          amountCents: due,
          merchant: entry.vendor,
          memo: `Balance ${entry.number}`,
          category: 'hardware',
          ref: `hwo:${orderId}`,
          at
        })
      : { ok: false as const, message: 'There is no payment method.' };
    if (!paid.ok) {
      if (attempt >= 4) return cancelOrder(entry);
      dc.set((s) => void (s.orders[orderId].status = 'awaiting_payment'));
      plan('order.ship', { orderId, attempt: attempt + 1 }, at + 3 * DAY, `ship:${orderId}`);
      mails.order(
        entry,
        `Payment needed to ship ${entry.number}`,
        [
          `Your systems are ready to ship, but the balance of ${usd(due)} could not be collected: ${paid.message} We hold them for 12 days.`
        ],
        true
      );
      return;
    }
    dc.set((s) => void (s.orders[orderId].paidCents = entry.totalCents));
  }
  // One truck in seven runs late.
  const r = rng(`${orderId}:freight`);
  const late = r.chance(0.14) ? r.int(2, 9) * DAY : 0;
  const arrivesAt = Math.max(entry.arrivesAt, at + 2 * DAY) + late;
  dc.set((s) => {
    s.orders[orderId].status = 'shipped';
    s.orders[orderId].arrivesAt = arrivesAt;
  });
  plan('order.arrive', { orderId }, arrivesAt, `arrive:${orderId}`);
  mails.order(entry, `${entry.number} has shipped`, [
    `Your order left our warehouse today and is expected on ${day(arrivesAt)}.${late ? ' The carrier reports a delay on this route.' : ''}`
  ]);
});

function cancelOrder(entry: HardwareOrder): void {
  dc.set((s) => void (s.orders[entry.id].status = 'canceled'));
  const back = Math.round(entry.paidCents * 0.8);
  const source = dc.get().orderSource[entry.id] ?? siteById(entry.siteId)?.payWith;
  const accountId =
    source && ('accountId' in source ? source.accountId : money.get().cards[source.cardId]?.accountId);
  if (accountId)
    credit({
      accountId,
      amountCents: back,
      merchant: entry.vendor,
      memo: `Canceled ${entry.number}`,
      category: 'refund',
      ref: `hwo:${entry.id}`,
      at: simNow()
    });
  mails.order(entry, `${entry.number} has been canceled`, [
    `The balance was not paid within 12 days. We refunded your deposit less a 20% restocking fee: ${usd(back)}.`
  ]);
}

export function addStock(item: Omit<StockItem, 'id' | 'receivedAt'>): StockItem {
  const at = simNow();
  const twin = Object.values(dc.get().stock).find(
    (s) =>
      s.kind === item.kind &&
      s.title === item.title &&
      s.location === item.location &&
      s.used === item.used &&
      s.unitCostCents === item.unitCostCents &&
      s.warrantyUntil === item.warrantyUntil
  );
  const entry: StockItem = twin
    ? { ...twin, quantity: twin.quantity + item.quantity }
    : { ...item, id: newId('stock'), receivedAt: at };
  dc.set((s) => void (s.stock[entry.id] = entry));
  return entry;
}
export function takeStock(id: Id, quantity: number): StockItem | null {
  const item = dc.get().stock[id];
  if (!item || item.quantity < quantity) return null;
  dc.set((s) => {
    s.stock[id].quantity -= quantity;
    if (s.stock[id].quantity <= 0) delete s.stock[id];
  });
  return { ...item, quantity };
}

onPlan('order.arrive', ({ orderId }, at) => {
  const entry = dc.get().orders[orderId];
  if (!entry || entry.status === 'canceled') return;
  dc.set((s) => void (s.orders[orderId].status = 'delivered'));
  for (const line of entry.lines) {
    const model = modelById(line.modelId);
    if (!model) continue;
    addStock({
      kind: model.gpuCount ? 'server' : 'chassis',
      title: model.name,
      skuId: model.skuId || undefined,
      modelId: model.id,
      quantity: line.quantity,
      location: siteById(entry.siteId)?.status === 'closed' ? 'home' : entry.siteId,
      used: model.vendor === 'Used' || model.id === 'ws-3090x4',
      unitCostCents: line.unitCents,
      warrantyUntil: at + model.warrantyMonths * 30.4 * DAY
    });
  }
  const what = entry.lines.map((l) => `${l.quantity} x ${l.name}`).join(', ');
  mails.order(entry, `Delivered: ${entry.number}`, [`${what} arrived today and was signed for at the dock.`]);
  alert({
    from: 'datacenter',
    title: 'Hardware delivered',
    body: `${what}. Ready to install.`,
    path: `/site/${entry.siteId}`
  });
});

/* ------------------------------------------------- parcels from shops --------------------------------------------- */

const CARD = /graphics|video card|gpu/i;
const COMPLETE = /desktop|gaming pc|tower|workstation|laptop|prebuilt|mini pc|computer/i;
/** The shelf says it best; a title like 'RTX PRO 6000 Workstation Edition Graphics Card' names a card. */
const isComputer = ({ title, category }: { title: string; category: string }): boolean =>
  CARD.test(category)
    ? false
    : /desktop|tower|laptop|computer|\bpcs?\b/i.test(category) ||
      (COMPLETE.test(title) &&
        (!/graphics card|video card|graphics board/i.test(title) || /\bpc\b|laptop|prebuilt/i.test(title)));

/** Graphics cards bought anywhere else (Amazon, Newegg) end up in the player's hallway. */
export function receiveParcel(parcel: DeliveredOrder): void {
  for (const item of parcel.items) {
    const sku = item.gpuSkuId ? (skuById(item.gpuSkuId) ?? skuByName(item.gpuSkuId)) : undefined;
    if (!sku || item.quantity < 1) continue;
    const complete = isComputer(item);
    addStock({
      kind: complete ? 'server' : 'gpu',
      title: complete ? item.title : sku.name,
      skuId: sku.id,
      modelId: complete ? `pc-${sku.id}` : undefined,
      quantity: item.quantity,
      location: 'home',
      used: /used|renewed|refurb/i.test(item.title),
      unitCostCents: item.priceCents,
      warrantyUntil: parcel.at + 2 * 365 * DAY
    });
  }
}
/** What the driver takes back is no longer in the hallway. What was built in or sold in between stays gone. */
function returnParcel(
  items: { title: string; category: string; quantity: number; gpuSkuId?: string }[]
): void {
  for (const item of items) {
    const sku = item.gpuSkuId ? (skuById(item.gpuSkuId) ?? skuByName(item.gpuSkuId)) : undefined;
    if (!sku) continue;
    if (!isComputer(item)) handBack(sku.id, item.quantity);
    else {
      const box = Object.values(dc.get().stock).find(
        ({ kind, modelId, title }) => kind === 'server' && modelId === `pc-${sku.id}` && title === item.title
      );
      if (box) takeStock(box.id, Math.min(box.quantity, item.quantity));
    }
  }
}
export const listenForParcels = (): (() => void) => {
  const stops = [
    bus.on('order.delivered', (parcel) => {
      sync();
      receiveParcel(parcel);
    }),
    bus.on('order.returned', ({ items }) => {
      sync();
      returnParcel(items);
    })
  ];
  return () => stops.forEach((stop) => stop());
};

/* ------------------------------------------------------- spares --------------------------------------------------- */

export function buySpares(input: {
  siteId: Id;
  kind: StockItem['kind'];
  skuId?: string;
  quantity: number;
  source: PaySource;
}): Result {
  sync();
  const quantity = Math.floor(input.quantity);
  const site = siteById(input.siteId);
  const part = PARTS.find((p) => p.kind === input.kind);
  const sku = input.kind === 'gpu' && input.skuId ? skuById(input.skuId) : undefined;
  if (!site || quantity < 1 || (!part && !sku?.usedUsd))
    return { ok: false, message: 'This part is not available.' };
  const unitCents = sku ? newGpuCents(sku.id) : (part as { unitCents: number }).unitCents;
  const at = simNow();
  const paid = charge({
    source: input.source,
    amountCents: unitCents * quantity,
    merchant: 'Enterprise Distribution',
    memo: `Spare parts for ${site.name}`,
    category: 'hardware',
    ref: `site:${site.id}`,
    at
  });
  if (!paid.ok) return { ok: false, message: paid.message };
  plan(
    'spares.arrive',
    {
      siteId: site.id,
      item: {
        kind: input.kind,
        title: sku ? sku.name : (part as { title: string }).title,
        skuId: sku?.id,
        quantity,
        location: site.id,
        used: false,
        unitCostCents: unitCents,
        warrantyUntil: at + 3 * 365 * DAY
      }
    },
    at + (2 + (hash(`${at}`) % 24) / 24) * DAY,
    newId('spares')
  );
  return { ok: true };
}
onPlan('spares.arrive', ({ siteId, item }) => {
  addStock(item);
  alert({
    from: 'datacenter',
    title: 'Spare parts arrived',
    body: `${item.quantity} x ${item.title}`,
    path: `/site/${siteId}`
  });
});

/** A new card costs its list price or the street price, whichever the market asks for. */
export const newGpuCents = (skuId: string): Cents => {
  const sku = mustSku(skuId);
  return Math.round(Math.max(sku.usedUsd * 1.12, sku.year >= 2022 ? sku.msrpUsd : 0) * 100);
};

/* ------------------------------------------------------- resale --------------------------------------------------- */

/** What a broker pays per unit: well below the street price, because the broker carries the risk. */
export function resaleCents(stockId: Id): Cents {
  const item = dc.get().stock[stockId];
  if (!item) return 0;
  const model = item.modelId ? modelById(item.modelId) : undefined;
  const sku = item.skuId ? skuById(item.skuId) : undefined;
  const cards = (sku?.usedUsd ?? 0) * 100 * (model?.gpuCount || 1);
  const rest = model ? Math.max(0, model.priceCents - cards * 1.2) * 0.22 : 0;
  const base = sku ? cards * 0.64 + rest : item.unitCostCents * 0.35;
  return Math.round(
    Math.min(
      base * (item.used ? 0.88 : 1),
      item.unitCostCents ? Math.max(item.unitCostCents * 0.95, base * 0.5) : base
    )
  );
}

export function sell(stockId: Id, quantity: number, to: Id): Result {
  sync();
  const account = money.get().accounts[to];
  if (!account || account.status !== 'active')
    return { ok: false, message: 'Choose an open account for the payout.' };
  const unit = resaleCents(stockId);
  const taken = takeStock(stockId, Math.floor(quantity));
  if (!taken || quantity < 1) return { ok: false, message: 'You do not have that many.' };
  plan(
    'resale.pay',
    { to, amountCents: unit * taken.quantity, title: `${taken.quantity} x ${taken.title}` },
    nextOfficeHour(clock.now(), 2.5 * DAY),
    newId('resale')
  );
  return {
    ok: true,
    message: `Pickup is booked. ${usd(unit * taken.quantity)} will be paid after inspection, usually within three business days.`
  };
}
/** Loose cards go back to whoever gave them. What is built into a server or was sold cannot be collected. */
export function handBack(skuId: string, quantity: number): number {
  sync();
  let left = Math.floor(quantity);
  for (const item of Object.values(dc.get().stock)) {
    if (left <= 0) break;
    if (item.kind !== 'gpu' || item.skuId !== skuId) continue;
    left -= takeStock(item.id, Math.min(left, item.quantity))?.quantity ?? 0;
  }
  return Math.floor(quantity) - Math.max(0, left);
}
onPlan('resale.pay', ({ to, amountCents, title }, at) => {
  credit({
    accountId: to,
    amountCents,
    merchant: 'IT Asset Recovery',
    memo: title,
    category: 'income',
    ref: 'resale',
    at
  });
});
