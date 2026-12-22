import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { breachAgreement, endAgreement, offerAgreement } from '@/world/agreements';
import { usd } from '@/world/money';
import { mustSku, SKUS } from '../catalog';
import { mails } from '../mail';
import { onPlan, plan, simNow, sync, unplan } from '../sim';
import { core } from '../state';
import { chargeCredits, ensureAccount, rateChanged } from './billing';
import { offersNow } from './offers';
import { POLICY } from './providers';
import type { CloudProvider, HeldCapacity, Reservation } from '@/contracts/compute';
import type { Cents, Id, Ms } from '@/contracts/common';

declare module '../sim' {
  interface Plans {
    'reservation.fee': { id: Id; attempt: number };
    'reservation.end': { id: Id };
  }
}

const MONTH = 30 * DAY;
const RETRY = 3 * DAY;
export const TERMS = [1, 3, 6, 12];

/** Longer and larger commitments cost less, as in the reserved-capacity price lists of GPU clouds. */
export const discountFor = (months: number, gpuCount: number): number =>
  ({ 1: 0.08, 3: 0.15, 6: 0.22, 12: 0.32 })[months as 1 | 3 | 6 | 12]! +
  (gpuCount >= 64 ? 0.08 : gpuCount >= 16 ? 0.04 : 0);

export interface ReservationTerms {
  provider: CloudProvider;
  skuId: string;
  gpuCount: number;
  months: number;
}

export interface ReservationQuote extends ReservationTerms {
  discount: number;
  listHourlyCents: number;
  monthlyCents: Cents;
}

/** Reads what a support agent wrote down: 'h100-sxm, 3 months'. */
export function readTerms(provider: CloudProvider, gpuCount = 0, text = ''): ReservationTerms | string {
  const wanted = text.toLowerCase();
  const sku = [...SKUS].sort((a, b) => b.id.length - a.id.length).find((s) => wanted.includes(s.id));
  if (!sku) return 'text has to contain the id of a GPU from the list';
  const months = Number(/(\d+)\s*(?:-\s*)?(?:month|mo\b)/.exec(wanted)?.[1]);
  if (!TERMS.includes(months)) return `the term has to be ${TERMS.join(', ')} months`;
  if (!Number.isInteger(gpuCount) || gpuCount < 1) return 'amount has to be the number of GPUs';
  if (gpuCount > 512) return 'more than 512 GPUs of one type cannot be held for one customer';
  return { provider, skuId: sku.id, gpuCount, months };
}

export function quoteReservation(terms: ReservationTerms): ReservationQuote | string {
  const prices = offersNow({ provider: terms.provider, skuId: terms.skuId })
    .filter((o) => o.tier !== 'spot')
    .map((o) => o.hourlyCents / o.gpuCount)
    .sort((a, b) => a - b);
  if (!prices.length) return `${POLICY[terms.provider].name} does not offer this GPU right now`;
  const listHourlyCents = prices[Math.floor(prices.length / 2)];
  const discount = discountFor(terms.months, terms.gpuCount);
  return {
    ...terms,
    discount,
    listHourlyCents,
    monthlyCents: Math.round(listHourlyCents * terms.gpuCount * (MONTH / HOUR) * (1 - discount))
  };
}

/** Sends the contract. Nothing is held and nothing is owed until it is signed in DocuSign. */
export function offerReservation(quote: ReservationQuote, counterpartyId: Id): void {
  const { provider, skuId, gpuCount, months, discount, listHourlyCents, monthlyCents } = quote;
  const { name, support } = POLICY[provider];
  const gpu = `${gpuCount}x ${mustSku(skuId).name}`;
  const now = clock.now();
  const agreement = offerAgreement({
    kind: 'service',
    title: `${name} reserved capacity: ${gpu}, ${months} ${months === 1 ? 'month' : 'months'}`,
    counterpartyId,
    counterpartyName: name,
    counterpartyEmail: support,
    owner: 'compute',
    expiresAt: now + 7 * DAY,
    penaltyCents: monthlyCents,
    text: [
      `# Reserved capacity order`,
      `**Provider:** ${name}  `,
      `**Capacity:** ${gpu}  `,
      `**Term:** ${months} ${months === 1 ? 'month' : 'months'} of 30 days from the date of signature`,
      `## 1. Price`,
      `${usd(monthlyCents)} per 30 days, charged in advance to the customer's prepaid credits. This is ${Math.round(discount * 100)}% below the list price of ${usd(Math.round(listHourlyCents))} per GPU and hour on the date of this order. Credits that do not cover a charge are topped up from the payment method on file.`,
      `## 2. Use`,
      `On-demand machines with this GPU are free of GPU charges while they fit into the reserved number, and can be started even when the region is sold out. Storage is billed as usual. Spot machines are not covered.`,
      `## 3. No refunds`,
      `Reserved GPUs are paid for whether they are used or not. The order ends by itself after the term.`,
      `## 4. Late payment`,
      `If a charge fails, the reservation is suspended and the charge is repeated after three days. If it fails again, ${name} may terminate this order and claim one further monthly charge as damages.`
    ].join('\n\n'),
    obligations: []
  });
  const reservation: Reservation & { months: number } = {
    id: newId('rsv'),
    provider,
    skuId,
    gpuCount,
    discount,
    monthlyCents,
    startsAt: 0,
    endsAt: 0,
    nextFeeAt: 0,
    agreementId: agreement.id,
    status: 'paused',
    months
  };
  core.set((s) => void (s.reservationOffers[agreement.id] = reservation));
}

function begin(agreementId: Id): void {
  const offer = core.get().reservationOffers[agreementId];
  if (!offer) return;
  sync();
  const now = simNow();
  const { months, ...reservation } = offer;
  const endsAt = now + months * MONTH;
  core.set((s) => {
    delete s.reservationOffers[agreementId];
    s.reservations[reservation.id] = { ...reservation, startsAt: now, endsAt, nextFeeAt: now };
  });
  plan('reservation.end', { id: reservation.id }, endsAt, `reserve-end:${reservation.id}`);
  collect(reservation.id, 0, now);
}

function collect(id: Id, attempt: number, at: Ms): void {
  const reservation = core.get().reservations[id];
  if (!reservation || reservation.status === 'ended') return;
  const { provider, monthlyCents, skuId, gpuCount } = reservation;
  const gpu = `${gpuCount}x ${mustSku(skuId).name}`;
  const paid = chargeCredits(provider, monthlyCents);
  if (paid.ok) {
    const nextFeeAt = at + MONTH;
    core.set((s) => void Object.assign(s.reservations[id], { status: 'active', nextFeeAt }));
    if (nextFeeAt < reservation.endsAt)
      plan('reservation.fee', { id, attempt: 0 }, nextFeeAt, `reserve:${id}`);
    mails.reservation(provider, `Your reservation of ${gpu} is paid`, [
      `We charged ${usd(monthlyCents)} to your credits for ${gpu}. The capacity is held for you for the next 30 days.`
    ]);
  } else if (attempt === 0) {
    core.set((s) => void (s.reservations[id].status = 'paused'));
    plan('reservation.fee', { id, attempt: 1 }, at + RETRY, `reserve:${id}`);
    mails.reservation(
      provider,
      `Payment for your reservation of ${gpu} failed`,
      [
        `We could not collect ${usd(monthlyCents)}: ${paid.message}`,
        `The reservation is suspended and your machines cost the normal hourly price. We try again on ${new Date(at + RETRY).toLocaleDateString('en-US', { dateStyle: 'long' })}. Please add credits before then.`
      ],
      true
    );
  } else {
    end(id);
    breachAgreement(reservation.agreementId, `${usd(monthlyCents)} for reserved GPUs was not paid`, at);
  }
  rateChanged();
}
onPlan('reservation.fee', ({ id, attempt }, at) => collect(id, attempt, at));

/* ---------------------------------------------- held under somebody's deal ----------------------------------------- */

/** The usual price per GPU on demand, for everything a provider has on its list. */
export function listPrices(provider: CloudProvider): { skuId: string; hourlyCents: number }[] {
  const prices = new Map<string, number[]>();
  for (const { skuId, hourlyCents, gpuCount, tier } of offersNow({ provider }))
    if (tier !== 'spot') prices.set(skuId, [...(prices.get(skuId) ?? []), hourlyCents / gpuCount]);
  return [...prices].map(([skuId, all]) => ({
    skuId,
    hourlyCents: all.sort((a, b) => a - b)[Math.floor(all.length / 2)]
  }));
}

const perHour = (cents: number): string =>
  cents ? `${usd(Math.round(cents))} per GPU and hour` : 'without a charge per hour';

/** Capacity from a partnership: no fee and no contract of its own, the price holds while machines run on it. */
export function hold(input: HeldCapacity): Reservation | null {
  const { provider, skuId, gpuCount, days, agreementId, fromName } = input;
  const sku = SKUS.find(({ id }) => id === skuId);
  if (!POLICY[provider] || !sku || !(gpuCount >= 1) || !(days > 0)) return null;
  sync();
  ensureAccount(provider);
  const now = simNow();
  const hourlyCents = Math.max(0, input.hourlyCents);
  const list = listPrices(provider).find((one) => one.skuId === skuId)?.hourlyCents ?? 0;
  const reservation: Reservation = {
    id: newId('rsv'),
    provider,
    skuId,
    gpuCount: Math.round(gpuCount),
    discount: list ? Math.max(0, 1 - hourlyCents / list) : 0,
    monthlyCents: 0,
    startsAt: now,
    endsAt: now + days * DAY,
    nextFeeAt: now + days * DAY,
    agreementId,
    status: 'active',
    hourlyCents,
    fromName
  };
  core.set((s) => {
    s.reservations[reservation.id] = reservation;
    // Nobody agrees on a thousand GPUs and then lets the limit of a new account stand in the way.
    if (provider === 'runpod')
      s.spendLimitCents = Math.max(
        s.spendLimitCents,
        Math.ceil(s.spendLimitCents + reservation.gpuCount * (hourlyCents + 10))
      );
  });
  plan('reservation.end', { id: reservation.id }, reservation.endsAt, `reserve-end:${reservation.id}`);
  mails.reservation(provider, `${gpuCount.toLocaleString('en-US')}x ${sku.name} are held for you`, [
    `Under your agreement with ${fromName} we keep ${gpuCount.toLocaleString('en-US')}x ${sku.name} for you until ${new Date(reservation.endsAt).toLocaleDateString('en-US', { dateStyle: 'long' })}, ${perHour(hourlyCents)}.`,
    `Deploy ${POLICY[provider].noun}s with this GPU as usual: the agreed price is applied automatically until all of them are in use, also when a region is sold out. ${POLICY[provider].storageExtra ? 'Storage is billed as usual. ' : ''}Spot machines are not covered.`
  ]);
  rateChanged();
  return reservation;
}

export function release(agreementId: Id): Reservation[] {
  const held = Object.values(core.get().reservations).filter(
    (r) => r.agreementId === agreementId && r.hourlyCents !== undefined && r.status !== 'ended'
  );
  if (!held.length) return [];
  sync();
  for (const { id, provider, gpuCount, skuId, fromName } of held) {
    end(id);
    mails.reservation(
      provider,
      `${gpuCount.toLocaleString('en-US')}x ${mustSku(skuId).name} are no longer held for you`,
      [
        `Your agreement with ${fromName ?? POLICY[provider].name} has ended, and with it the agreed price. Machines that are still running are billed at the normal hourly price from now on. Stop the ones you do not need.`
      ],
      true
    );
  }
  return held;
}

function end(id: Id): void {
  unplan(`reserve:${id}`);
  unplan(`reserve-end:${id}`);
  core.set((s) => {
    if (s.reservations[id]) s.reservations[id].status = 'ended';
  });
  rateChanged();
}
onPlan('reservation.end', ({ id }) => {
  const reservation = core.get().reservations[id];
  if (!reservation || reservation.status === 'ended') return;
  end(id);
  // A partnership is about more than its GPUs and ends by its own terms.
  if (reservation.hourlyCents === undefined)
    endAgreement(reservation.agreementId, 'completed', 'The reserved term is over');
  mails.reservation(reservation.provider, 'Your reservation has ended', [
    `The term for ${reservation.gpuCount}x ${mustSku(reservation.skuId).name} is over. Machines that are still running are billed at the normal hourly price from now on.`
  ]);
});

export const watchReservations = (): (() => void) =>
  bus.on('agreement.changed', ({ agreement, event }) => {
    if (agreement.owner !== 'compute') return;
    if (event === 'signed') begin(agreement.id);
    else if (event === 'declined' || event === 'expired')
      core.set((s) => void delete s.reservationOffers[agreement.id]);
    else if (event === 'breached' || event === 'terminated') {
      const held = Object.values(core.get().reservations).find((r) => r.agreementId === agreement.id);
      if (held && held.status !== 'ended') end(held.id);
    }
  });
