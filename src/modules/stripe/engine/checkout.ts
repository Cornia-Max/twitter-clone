import { clock, DAY } from '@/kernel/clock';
import { newToken } from '@/kernel/ids';
import { currentCompany } from '@/world/company';
import { apiSession, itemsTotal } from './api-objects';
import { discountOf, redeem } from './catalog';
import { createCustomer, customerByEmail, saveMethod } from './customers';
import { emitEvent } from './events';
import { sendReceipt, takePayment } from './payments';
import { flows, getMerchant, isRecurring, linkUrl, stripe } from './state';
import { createSubscription } from './subscriptions';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { Address, CardFacts, LineItem, Link, Payment, Session, TestOutcome } from './types';

export interface SessionInput extends Partial<Omit<Session, 'id' | 'live' | 'status' | 'items'>> {
  items: LineItem[];
}

export function createSession(live: boolean, input: SessionInput): Session {
  const now = clock.now();
  const recurring = input.items.some(({ priceId }) => {
    const price = stripe.get().prices[priceId];
    return price && isRecurring(price);
  });
  const session: Session = {
    mode: recurring ? 'subscription' : 'payment',
    metadata: {},
    allowPromotionCodes: false,
    uiMode: 'hosted_page',
    ...input,
    id: newToken(live ? 'cs_live_' : 'cs_test_', 58),
    live,
    status: 'open',
    createdAt: now,
    expiresAt: input.expiresAt ?? now + DAY,
    totalCents:
      itemsTotal(input.items) -
      discountOf(stripe.get().coupons[input.couponId ?? ''], itemsTotal(input.items))
  };
  flows.set((s) => void (s.sessions[session.id] = session));
  return session;
}

export const linkBySlug = (slug: string): Link | undefined => {
  const clean = slug.replace(/^test_/, '');
  return Object.values(stripe.get().links).find(
    (l) => l.slug === clean && l.live === !slug.startsWith('test_')
  );
};
export const linkByUrl = (url: string): Link | undefined =>
  Object.values(stripe.get().links).find((l) => linkUrl(l) === url.replace(/[?#].*$/, ''));

/** Opening a payment link starts a session of its own, as Stripe does. */
export function sessionForLink(link: Link, extra: Partial<SessionInput> = {}): Session {
  stripe.set((s) => void s.links[link.id].views++);
  return createSession(link.live, {
    ...extra,
    items: extra.items ?? link.items,
    linkId: link.id,
    allowPromotionCodes: link.allowPromotionCodes,
    metadata: { ...link.metadata },
    successUrl: link.redirectUrl
  });
}

export function expireSessions(now: Ms): void {
  for (const session of Object.values(flows.get().sessions))
    if (session.status === 'open' && session.expiresAt <= now) expireSession(session.id, session.expiresAt);
}
export function expireSession(id: Id, at: Ms = clock.now()): Session | undefined {
  if (flows.get().sessions[id]?.status !== 'open') return undefined;
  flows.set((s) => void (s.sessions[id].status = 'expired'));
  const session = flows.get().sessions[id];
  emitEvent(session.live, 'checkout.session.expired', apiSession(session), at);
  return session;
}

export const sessionTotal = (
  session: Pick<Session, 'items' | 'couponId' | 'trialDays'>
): { subtotalCents: Cents; discountCents: Cents; dueCents: Cents } => {
  const subtotalCents = itemsTotal(session.items);
  const discountCents = discountOf(stripe.get().coupons[session.couponId ?? ''], subtotalCents);
  return {
    subtotalCents,
    discountCents,
    dueCents: trialOf(session) ? 0 : subtotalCents - discountCents
  };
};
export const trialOf = (session: Pick<Session, 'items' | 'trialDays'>): number =>
  session.trialDays ?? stripe.get().prices[session.items[0]?.priceId]?.trialDays ?? 0;

export const itemsLabel = (items: LineItem[]): string =>
  items
    .map(({ priceId }) => stripe.get().products[stripe.get().prices[priceId]?.productId ?? '']?.name)
    .filter(Boolean)
    .join(', ');

export interface Payer {
  name: string;
  email: string;
  phone?: string;
  card: CardFacts;
  source?: PaySource;
  outcome?: TestOutcome;
  isPlayer?: boolean;
  country?: string;
  /** Where the goods go. */
  shipping?: { name: string; address: Address };
  /** When it happens, if that was earlier than now. */
  at?: Ms;
}

export type CompleteResult =
  { ok: true; session: Session; payment?: Payment } | { ok: false; message: string; payment?: Payment };

/** The buyer pressed Pay. */
export function completeSession(id: Id, payer: Payer): CompleteResult {
  const session = flows.get().sessions[id];
  const merchant = getMerchant();
  if (!session || !merchant) return { ok: false, message: 'This Checkout Session could not be found.' };
  if (session.status !== 'open')
    return {
      ok: false,
      message: 'This Checkout Session is no longer active. It may have been completed or expired.'
    };
  if (session.live && (merchant.status !== 'active' || merchant.hold?.charges))
    return {
      ok: false,
      message: 'This merchant cannot currently accept payments. Your card was not charged.'
    };

  const known = session.customerId
    ? flows.get().customers[session.customerId]
    : customerByEmail(payer.email, session.live);
  const customer =
    known ??
    createCustomer(
      session.live,
      {
        name: payer.name,
        email: payer.email,
        phone: payer.phone,
        country: payer.country ?? payer.card.country,
        isPlayer: payer.isPlayer
      },
      payer.at
    );
  const method = saveMethod(session.live, {
    card: payer.card,
    source: payer.source,
    outcome: payer.outcome,
    name: payer.name,
    email: payer.email,
    customerId: customer.id
  });
  flows.set((s) => void (s.customers[customer.id].methodId ??= method.id));

  const { dueCents } = sessionTotal(session);
  const shared = {
    customerId: customer.id,
    methodId: method.id,
    card: payer.card,
    source: payer.source,
    outcome: payer.outcome,
    at: payer.at
  };
  let payment: Payment | undefined;
  let subscriptionId: Id | undefined;
  if (session.mode === 'subscription') {
    const [item] = session.items;
    const made = createSubscription(session.live, {
      ...shared,
      priceId: item.priceId,
      quantity: item.quantity,
      couponId: session.couponId,
      trialDays: session.trialDays,
      metadata: session.metadata
    });
    payment = made.payment;
    subscriptionId = made.subscription.id;
    if (payment && payment.status !== 'succeeded')
      flows.set((s) => void delete s.subscriptions[subscriptionId!]);
  } else if (session.mode === 'payment' && dueCents > 0)
    payment = takePayment({
      ...shared,
      live: session.live,
      amountCents: dueCents,
      description: itemsLabel(session.items),
      name: payer.name,
      email: payer.email,
      metadata: session.metadata,
      sessionId: session.id,
      linkId: session.linkId
    });
  if (payment && payment.status !== 'succeeded') {
    const paymentId = payment.id;
    flows.set((s) => void (s.sessions[id].paymentId = paymentId));
    return { ok: false, message: payment.failure?.message ?? 'Your card was declined.', payment };
  }
  flows.set(
    (s) =>
      void Object.assign(s.sessions[id], {
        status: 'complete',
        customerId: customer.id,
        email: payer.email,
        paymentId: payment?.id,
        subscriptionId,
        totalCents: dueCents,
        ...(session.shipsTo && payer.shipping && { shipping: payer.shipping })
      })
  );
  if (session.linkId) stripe.set((s) => void s.links[session.linkId!].uses++);
  redeem(session.couponId);
  const done = flows.get().sessions[id];
  emitEvent(done.live, 'checkout.session.completed', apiSession(done), payer.at);
  if (payment && payer.isPlayer) sendReceipt(payment);
  return { ok: true, session: done, payment };
}

/** Where the buyer goes afterwards, with Stripe's placeholder filled in. */
export const successUrlOf = (session: Session): string | undefined =>
  session.successUrl?.replace(/\{CHECKOUT_SESSION_ID\}/g, session.id);

export const businessName = (): string => getMerchant()?.name ?? currentCompany()?.name ?? 'Business';

/** The buyer changes the quantity or enters a promotion code. */
export function adjustSession(id: Id, change: { quantity?: number; couponId?: Id | null }): void {
  flows.set((s) => {
    const session = s.sessions[id];
    if (session?.status !== 'open') return;
    if (change.quantity) session.items[0].quantity = Math.max(1, Math.min(99, change.quantity));
    if (change.couponId !== undefined) session.couponId = change.couponId ?? undefined;
    const total = itemsTotal(session.items);
    session.totalCents = total - discountOf(stripe.get().coupons[session.couponId ?? ''], total);
  });
}
