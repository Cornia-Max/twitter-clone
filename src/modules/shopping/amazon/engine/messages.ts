import { bus } from '@/kernel/bus';
import { clock, HOUR } from '@/kernel/clock';
import { deliverEmail, notify } from '@/world/comms';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { dayText, localText } from '../../shared/zone';
import { addressLines } from './cart';
import { deliveryPhoto } from './doorstep';
import { shortTitle } from './products';
import { collection, expected } from './shipping';
import { amazon } from './state';
import type { Cents, Ms } from '@/contracts/common';
import type { Order, OrderLine, Parcel, ReturnCase } from './types';

/** Late news is no news: after a long absence only what is still of interest rings. */
const STALE: Ms = 36 * HOUR;

const escape = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const SITE = 'https://www.amazon.com';

/** The plain white card Amazon's order mails are made of. */
function page(input: {
  heading: string;
  lead: string;
  button: { label: string; url: string };
  steps?: number;
  rows?: { title: string; detail: string; amount?: string }[];
  total?: string;
  note?: string;
}): string {
  const STEPS = ['Ordered', 'Shipped', 'Out for delivery', 'Delivered'];
  const steps =
    input.steps === undefined
      ? ''
      : `<table role="presentation" width="100%" style="margin:18px 0 6px;border-collapse:collapse"><tr>${STEPS.map(
          (label, i) =>
            `<td style="width:25%;padding:0 3px"><div style="height:6px;border-radius:3px;background:${i < (input.steps ?? 0) ? '#0b7b3c' : '#d5d9d9'}"></div><div style="font-size:12px;line-height:18px;color:${i < (input.steps ?? 0) ? '#0f1111' : '#565959'};padding-top:5px">${label}</div></td>`
        ).join('')}</tr></table>`;
  const rows = (input.rows ?? [])
    .map(
      ({ title, detail, amount }) =>
        `<tr><td style="padding:14px 0;border-top:1px solid #e7e9ec;font-size:14px;line-height:20px;color:#0f1111">${escape(title)}<br><span style="color:#565959">${escape(detail)}</span></td><td style="padding:14px 0;border-top:1px solid #e7e9ec;text-align:right;vertical-align:top;font-size:14px;font-weight:700">${amount ?? ''}</td></tr>`
    )
    .join('');
  return `<div style="background:#fff;font-family:'Amazon Ember',Arial,sans-serif;color:#0f1111;max-width:600px;margin:0 auto;padding:20px">
<div style="font-size:25px;font-weight:700;letter-spacing:-1.2px;color:#0f1111">amazon<span style="color:#ff9900">.</span></div>
<h1 style="font-size:22px;line-height:28px;margin:22px 0 6px">${escape(input.heading)}</h1>
<p style="font-size:15px;line-height:21px;margin:0">${escape(input.lead)}</p>${steps}
<p style="margin:20px 0"><a href="${input.button.url}" style="display:inline-block;background:#ffd814;border-radius:100px;color:#0f1111;font-size:14px;padding:10px 26px;text-decoration:none">${escape(input.button.label)}</a></p>
<table role="presentation" width="100%" style="border-collapse:collapse">${rows}</table>
${input.total ? `<p style="border-top:1px solid #e7e9ec;margin:0;padding:14px 0;text-align:right;font-size:16px;font-weight:700">${escape(input.total)}</p>` : ''}
${input.note ? `<p style="font-size:12px;line-height:17px;color:#565959">${escape(input.note)}</p>` : ''}</div>`;
}

const FROM = {
  order: { name: 'Amazon.com', email: 'auto-confirm@amazon.com' },
  shipping: { name: 'Amazon.com', email: 'shipment-tracking@amazon.com' },
  delivery: { name: 'Amazon.com', email: 'order-update@amazon.com' },
  returns: { name: 'Amazon.com', email: 'return@amazon.com' },
  account: { name: 'Amazon.com', email: 'account-update@amazon.com' }
};

/** 'Ordered: "ASUS TUF Gaming..." and 2 more items' */
function subjectOf(lines: OrderLine[]): string {
  const more = lines.length - 1;
  return `"${shortTitle(lines[0]?.title ?? 'Your items', 42)}"${more > 0 ? ` and ${more} more item${more > 1 ? 's' : ''}` : ''}`;
}
const rowsOf = (lines: OrderLine[]) =>
  lines.map((line) => ({
    title: shortTitle(line.title, 90),
    detail: [line.optionText, `Quantity: ${line.quantity}`].filter(Boolean).join(' · '),
    amount: usd(line.unitCents * line.quantity)
  }));

const windowText = (window: [Ms, Ms], now: Ms): string => dayText(window[1], now);

export const orderPath = (order: Pick<Order, 'id'>): string => `/orders/${order.id}`;
export const trackPath = (order: Pick<Order, 'id'>, parcel: Pick<Parcel, 'id'>): string =>
  `/track/${order.id}/${parcel.id}`;

export function mailOrdered(order: Order): void {
  const first = Math.min(...order.parcels.map(({ promise }) => promise[1]));
  const url = SITE + orderPath(order);
  deliverEmail({
    from: FROM.order,
    subject: `Ordered: ${subjectOf(order.lines)}`,
    text: `Thanks for your order, ${playerName()}!\n\nArriving ${windowText([first, first], order.at)}\nOrder # ${order.id}\n\n${order.lines
      .map((line) => `* ${line.title}\n  Quantity: ${line.quantity}  ${usd(line.unitCents * line.quantity)}`)
      .join(
        '\n'
      )}\n\nShip to\n${[order.address.name, ...addressLines(order.address)].join('\n')}\n\nTotal ${usd(order.chargedCents + order.giftCents)}\nPaid with ${order.paidWith}\n\nView or edit order: ${url}`,
    html: page({
      heading: `Thanks for your order, ${playerName().split(' ')[0]}!`,
      lead: `Arriving ${windowText([first, first], order.at)} · ${order.address.name}, ${order.address.city}`,
      button: { label: 'View or edit order', url },
      steps: 1,
      rows: rowsOf(order.lines),
      total: `Total ${usd(order.chargedCents + order.giftCents)}`,
      note: `Order # ${order.id}. Paid with ${order.paidWith}.`
    }),
    category: 'updates',
    brand: 'amazon',
    at: order.at
  });
}

const linesIn = (order: Order, parcel: Parcel): OrderLine[] => parcel.lines.map((i) => order.lines[i]);

export function tellShipped(order: Order, parcel: Parcel, at: Ms): void {
  const lines = linesIn(order, parcel);
  const url = SITE + trackPath(order, parcel);
  const when = windowText(expected(parcel), at);
  deliverEmail({
    from: FROM.shipping,
    subject: `Shipped: ${subjectOf(lines)}`,
    text: `Your package has shipped.\n\nArriving ${when}\n\n${lines.map(({ title, quantity }) => `* ${title}\n  Quantity: ${quantity}`).join('\n')}\n\nCarrier: ${parcel.carrier}\nTracking ID: ${parcel.tracking}\n\nTrack package: ${url}`,
    html: page({
      heading: 'Your package was shipped!',
      lead: `Arriving ${when}`,
      button: { label: 'Track package', url },
      steps: 2,
      rows: rowsOf(lines),
      note: `Order # ${order.id}. Shipped with ${parcel.carrier}, tracking ID ${parcel.tracking}.`
    }),
    category: 'updates',
    brand: 'amazon',
    at
  });
}

export function tellOut(order: Order, parcel: Parcel, at: Ms): void {
  if (clock.now() - at > STALE) return;
  const [from, to] = expected(parcel);
  const time = (ms: Ms): string => localText(ms, { hour: 'numeric' });
  notify({
    appId: 'amazon',
    title: 'Out for delivery',
    body: `${shortTitle(order.lines[parcel.lines[0]].title, 60)} is arriving today, ${time(from)} - ${time(to)}.`,
    path: trackPath(order, parcel),
    group: `parcel:${parcel.id}`,
    at
  });
}

export function tellDelivered(order: Order, parcel: Parcel, at: Ms): void {
  const lines = linesIn(order, parcel);
  const url = SITE + trackPath(order, parcel);
  const where = parcel.events[parcel.events.length - 1].text;
  notify({
    appId: 'amazon',
    title: 'Your package was delivered',
    body: `${where}. ${shortTitle(lines[0].title, 60)}${lines.length > 1 ? ` and ${lines.length - 1} more` : ''}`,
    path: trackPath(order, parcel),
    group: `parcel:${parcel.id}`,
    ...(amazon.get().deliveryPhotos && { imageUrl: deliveryPhoto(order, { ...parcel, deliveredAt: at }) }),
    at
  });
  deliverEmail({
    from: FROM.delivery,
    subject: `Delivered: ${subjectOf(lines)}`,
    text: `Your package was delivered!\n\n${where}, ${localText(at, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}\n\n${lines.map(({ title, quantity }) => `* ${title}\n  Quantity: ${quantity}`).join('\n')}\n\nView or manage: ${url}`,
    html: page({
      heading: 'Your package was delivered!',
      lead: `${where}, ${localText(at, { weekday: 'long', hour: 'numeric', minute: '2-digit' })}`,
      button: { label: 'Your Orders', url },
      steps: 4,
      rows: rowsOf(lines),
      note: `Order # ${order.id}. Something wrong? You can return most items within 30 days.`
    }),
    category: 'updates',
    brand: 'amazon',
    at
  });
}

export function tellDelayed(order: Order, parcel: Parcel, reason: string, at: Ms): void {
  const when = windowText(expected(parcel), at);
  notify({
    appId: 'amazon',
    title: 'Your package is delayed',
    body: `${reason}. Now expected ${when}.`,
    path: trackPath(order, parcel),
    group: `parcel:${parcel.id}`,
    at
  });
  deliverEmail({
    from: FROM.shipping,
    subject: `Delivery update: ${subjectOf(linesIn(order, parcel))}`,
    text: `We're sorry, your package is running late.\n\n${reason}.\nNow expected ${when}.\n\nTrack package: ${SITE}${trackPath(order, parcel)}`,
    html: page({
      heading: 'Your package is running late',
      lead: `${reason}. Now expected ${when}.`,
      button: { label: 'Track package', url: SITE + trackPath(order, parcel) },
      steps: 2,
      note: `Order # ${order.id}`
    }),
    category: 'updates',
    brand: 'amazon',
    at
  });
}

export function mailReturnStarted(order: Order, entry: ReturnCase): void {
  const line = order.lines[entry.line];
  const day = localText(entry.pickupAt, { weekday: 'long', month: 'long', day: 'numeric' });
  const { by, todo } = collection(order.address.countryCode);
  const next =
    entry.want === 'replacement'
      ? 'Your replacement is on its way and costs nothing.'
      : `Your refund of ${usd(entry.refundCents)} is issued when we have received the item.`;
  deliverEmail({
    from: FROM.returns,
    subject: `Your return of ${subjectOf([line])}`,
    text: `Return started\n\n${line.title}\nQuantity: ${entry.quantity}\n\n${by} picks it up on ${day}. ${todo}\n${next}`,
    html: page({
      heading: 'Your return is set up',
      lead: `${by} picks it up on ${day}. ${todo} ${next}`,
      button: { label: 'View return status', url: `${SITE}${orderPath(order)}` },
      rows: [{ title: shortTitle(line.title, 90), detail: `Quantity: ${entry.quantity}` }],
      note: `Order # ${order.id}`
    }),
    category: 'updates',
    brand: 'amazon',
    at: entry.startedAt
  });
}

export function mailRefunded(order: Order, title: string, cents: Cents, at: Ms, toBalance: boolean): void {
  if (cents <= 0) return;
  const where = toBalance ? 'your Amazon Gift Card balance' : order.paidWith;
  deliverEmail({
    from: FROM.returns,
    subject: `Your refund for "${shortTitle(title, 42)}"`,
    text: `We've issued your refund of ${usd(cents)} to ${where}.\n\nOrder # ${order.id}`,
    html: page({
      heading: `Refund issued: ${usd(cents)}`,
      lead: `We sent it to ${where}. Banks can take a few days to show it.`,
      button: { label: 'View order', url: `${SITE}${orderPath(order)}` },
      rows: [{ title: shortTitle(title, 90), detail: 'Refund', amount: usd(cents) }],
      note: `Order # ${order.id}`
    }),
    category: 'updates',
    brand: 'amazon',
    at
  });
}

export const mailAccount = (
  subject: string,
  heading: string,
  lead: string,
  path: string,
  label: string,
  at?: Ms
): void =>
  void deliverEmail({
    from: FROM.account,
    subject,
    text: `${heading}\n\n${lead}\n\n${label}: ${SITE}${path}`,
    html: page({ heading, lead, button: { label, url: SITE + path } }),
    category: 'updates',
    brand: 'amazon',
    ...(at && { at })
  });

/** Members hear about what happens to the money from the shop too. */
export const listenToPrime = (): (() => void) =>
  bus.on('money.subscription', ({ subscription, event }) => {
    if (subscription.ref !== 'amazon:prime') return;
    const until = localText(subscription.nextAt, { month: 'long', day: 'numeric', year: 'numeric' });
    if (event === 'started')
      mailAccount(
        'Welcome to Amazon Prime',
        subscription.trialUntil ? 'Your 30-day free trial has started' : 'Welcome to Prime',
        subscription.trialUntil
          ? `Free fast delivery starts now. Your membership costs ${usd(subscription.amountCents)} per ${subscription.interval} from ${until} unless you cancel before.`
          : `Free fast delivery starts now. Your membership renews on ${until}.`,
        '/prime',
        'Manage your membership'
      );
    if (event === 'failed')
      mailAccount(
        'Action needed: update your Prime payment method',
        'We couldn’t process your Prime payment',
        'Your benefits are on hold until the payment goes through. Update your payment method to keep Prime.',
        '/prime',
        'Update payment method'
      );
    if (event === 'canceled')
      mailAccount(
        'Your Prime membership has been canceled',
        'Your Prime membership ends',
        'You won’t be charged again. You can come back any time.',
        '/prime',
        'Manage your membership'
      );
  });
