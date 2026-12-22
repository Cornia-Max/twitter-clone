import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { tell } from './account';
import { API_VERSION, apiEvent } from './api-objects';
import { stripeId } from './ids';
import { sign } from './signature';
import { dev, getMerchant } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { JsonObject } from './api-objects';
import type { Delivery, Endpoint, StripeEvent } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'stripe.webhook': { eventId: Id; endpointId: Id; attempt: number };
  }
}

/** Waits between attempts. Live events are tried for three days, test events a few times. */
const RETRIES: Ms[] = [
  5 * MINUTE,
  30 * MINUTE,
  2 * HOUR,
  5 * HOUR,
  10 * HOUR,
  12 * HOUR,
  12 * HOUR,
  12 * HOUR,
  12 * HOUR
];

export const wants = (endpoint: Endpoint, type: string): boolean =>
  endpoint.enabled &&
  endpoint.events.some(
    (e) => e === '*' || e === type || (e.endsWith('.*') && type.startsWith(e.slice(0, -1)))
  );

/** Writes down that something happened and tells every endpoint that asked for it. */
export function emitEvent(
  live: boolean,
  type: string,
  object: JsonObject,
  at: Ms = clock.now(),
  extra: { previous?: JsonObject; requestId?: string } = {}
): StripeEvent {
  const event: StripeEvent = {
    id: stripeId('evt_1'),
    live,
    type,
    at,
    object: JSON.stringify(object),
    previous: extra.previous && JSON.stringify(extra.previous),
    requestId: extra.requestId
  };
  dev.set((s) => {
    s.events.unshift(event);
    if (s.events.length > 900) s.events.length = 700;
  });
  for (const endpoint of Object.values(dev.get().endpoints))
    if (endpoint.live === live && wants(endpoint, type)) enqueue(event.id, endpoint.id, 1);
  return event;
}

const queue: { eventId: Id; endpointId: Id; attempt: number }[] = [];
let working = 0;

function enqueue(eventId: Id, endpointId: Id, attempt: number): void {
  queue.push({ eventId, endpointId, attempt });
  if (working < 3) void work();
}

async function work(): Promise<void> {
  working++;
  try {
    // The caller finishes first, so that its handler finds the records an event talks about.
    await new Promise((resolve) => setTimeout(resolve, 30));
    for (let next = queue.shift(); next; next = queue.shift()) await deliver(next);
  } finally {
    working--;
  }
}

async function deliver(input: { eventId: Id; endpointId: Id; attempt: number }): Promise<void> {
  const event = dev.get().events.find(({ id }) => id === input.eventId);
  const endpoint = dev.get().endpoints[input.endpointId];
  if (!event || !endpoint?.enabled) return;
  const payload = JSON.stringify(apiEvent(event, 1), null, 2);
  const at = clock.now();
  let status = 0;
  let body = '';
  try {
    const net = tryService('net');
    if (!net) throw new Error('No network');
    const signature = await sign(payload, endpoint.secret, Math.floor(at / 1000));
    const response = await Promise.race([
      net.fetch({
        url: endpoint.url,
        method: 'POST',
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'user-agent': 'Stripe/1.0 (+https://stripe.com/docs/webhooks)',
          'stripe-signature': signature,
          accept: '*/*; q=0.5, application/xml'
        },
        body: payload,
        origin: 'visitor'
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Timed out')), 20_000))
    ]);
    status = response.status;
    body = response.encoding === 'base64' ? '(binary)' : response.body.slice(0, 2000);
  } catch (error) {
    body = error instanceof Error ? error.message : 'Failed to connect to remote host';
  }
  const failed = status < 200 || status >= 300;
  const wait = failed ? RETRIES[input.attempt - 1] : undefined;
  const again = wait !== undefined && (event.live || input.attempt < 4);
  const delivery: Delivery = {
    id: stripeId('wd_1'),
    eventId: event.id,
    endpointId: endpoint.id,
    at,
    attempt: input.attempt,
    status,
    body,
    nextAt: again ? at + wait : undefined
  };
  dev.set((s) => {
    s.deliveries.unshift(delivery);
    if (s.deliveries.length > 900) s.deliveries.length = 700;
  });
  if (event.live) judge(endpoint.id, failed, at);
  if (again)
    schedule(
      'stripe.webhook',
      { ...input, attempt: input.attempt + 1 },
      { at: at + wait, key: `stripe.webhook:${event.id}:${endpoint.id}` }
    );
}

const WARN_AFTER = 2 * DAY;
const GIVE_UP_AFTER = 9 * DAY;

/** An endpoint that never answers gets a warning first, and nothing at all a week later. */
function judge(endpointId: Id, failed: boolean, at: Ms): void {
  const before = dev.get().endpoints[endpointId];
  if (!before) return;
  if (!failed) {
    if (before.failing) dev.set((s) => void delete s.endpoints[endpointId].failing);
    return;
  }
  const { since, count, warned } = before.failing ?? { since: at, count: 0, warned: false };
  const over = at - since > GIVE_UP_AFTER;
  const warnNow = !warned && !over && at - since > WARN_AFTER;
  dev.set((s) => {
    const endpoint = s.endpoints[endpointId];
    endpoint.failing = { since, count: count + 1, warned: warned || warnNow };
    if (over) endpoint.enabled = false;
  });
  const day = (when: Ms): string =>
    new Date(when).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  if (over)
    tell(
      'Webhook endpoint disabled',
      `We've disabled your webhook endpoint at ${before.url}`,
      [
        `We've been unable to send events in live mode to this endpoint since ${day(since)}, so we stopped trying.`,
        '',
        'Once it works again, enable it in Workbench. Events of the last 30 days can be sent again from there.'
      ],
      `/webhooks/${endpointId}`,
      at
    );
  else if (warnNow)
    tell(
      'Webhook endpoint is failing',
      `[Action required] We're having trouble sending requests in live mode to ${before.url}`,
      [
        `We've had some trouble sending requests in live mode to the following URL associated with your account ${getMerchant()?.name}:`,
        '',
        before.url,
        '',
        `We've tried ${count + 1} times since ${day(since)}, and none of our requests got an answer with a 2xx status.`,
        '',
        `If this endpoint is important to your Stripe integration, please try and fix the issue. We will stop sending events to it by ${day(since + GIVE_UP_AFTER)}. If it is not, you can remove it.`,
        '',
        'Deliveries and the answers of your server: https://dashboard.stripe.com/webhooks'
      ],
      `/webhooks/${endpointId}`,
      at
    );
}

export const startWebhooks = (): (() => void) =>
  onTask('stripe.webhook', ({ eventId, endpointId, attempt }) => enqueue(eventId, endpointId, attempt));

export const resend = (eventId: Id, endpointId: Id): void => enqueue(eventId, endpointId, 1);

/** Something is still going to be sent, or being tried right now. */
export const pendingFor = (eventId: Id): boolean =>
  dev.get().deliveries.find((d) => d.eventId === eventId)?.nextAt !== undefined;

export const EVENT_TYPES = [
  'account.updated',
  'balance.available',
  'billing.meter.created',
  'charge.captured',
  'charge.dispute.closed',
  'charge.dispute.created',
  'charge.dispute.updated',
  'charge.failed',
  'charge.refunded',
  'charge.succeeded',
  'checkout.session.async_payment_succeeded',
  'checkout.session.completed',
  'checkout.session.expired',
  'coupon.created',
  'coupon.deleted',
  'customer.created',
  'customer.deleted',
  'customer.updated',
  'customer.subscription.created',
  'customer.subscription.deleted',
  'customer.subscription.trial_will_end',
  'customer.subscription.updated',
  'invoice.created',
  'invoice.finalized',
  'invoice.paid',
  'invoice.payment_failed',
  'invoice.payment_succeeded',
  'invoice.sent',
  'invoice.voided',
  'payment_intent.amount_capturable_updated',
  'payment_intent.canceled',
  'payment_intent.created',
  'payment_intent.payment_failed',
  'payment_intent.succeeded',
  'payment_link.created',
  'payment_link.updated',
  'payment_method.attached',
  'payout.created',
  'payout.failed',
  'payout.paid',
  'price.created',
  'price.updated',
  'product.created',
  'product.deleted',
  'product.updated',
  'refund.created'
] as const;

export { API_VERSION };
