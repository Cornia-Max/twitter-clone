import { BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { notify } from '@/world/comms';
import { askDesk, carryOut, openDesk } from '@/world/desks';
import { usd } from '@/world/money';
import { localText } from '../../shared/zone';
import { canCancel, cancelParcel, lostSince, orderById, payBack, remaining, replace } from './orders';
import { primeStatus } from './prime';
import { expected, parcelStatus } from './shipping';
import { amazon } from './state';
import type { Ability } from '@/contracts/actors';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { SimAccount } from '@/contracts/identity';
import type { Desk, DeskAction } from '@/world/desks';
import type { StoredOrder } from './orders';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'shopping.support.ask': { since: number };
    'shopping.support.say': { messages: string[]; actions: DeskAction[] };
  }
}

const CREDIT_LIMIT = 25_00;
const CREDIT_TEXT = 'Courtesy credit from customer service';

const ordersOf = (account?: SimAccount): StoredOrder[] =>
  account ? amazon.get().orders.filter(({ accountId }) => accountId === account.id) : [];

const day = (at: number): string => localText(at, { month: 'short', day: 'numeric', hour: 'numeric' });

function describe(order: StoredOrder, now: number): string {
  const parcels = order.parcels.map((parcel) => {
    const status = parcelStatus(parcel, now);
    const state =
      status.stage === 'delivered'
        ? `delivered ${day(status.deliveredAt ?? now)} (${status.history[0].text})${parcel.fate === 'damaged' ? '; the driver noted a crushed box' : ''}`
        : status.stage === 'lost'
          ? 'LOST: no scan since it left the warehouse'
          : `${status.stage}${status.late ? ', LATE' : ''}, promised until ${day(expected(parcel)[1])}`;
    return `${parcel.lines.map((i) => `#${i + 1}`).join(' ')} ${state}`;
  });
  const lines = order.lines.map(
    (line, i) =>
      `#${i + 1} ${line.quantity}x ${line.title.slice(0, 70)} at ${usd(line.unitCents)}, sold by ${line.seller}${line.gone ? `, ${line.gone} already cancelled or returned` : ''}`
  );
  return `Order ${order.id}, ${day(order.at)}, paid ${usd(order.chargedCents + order.giftCents)}, refunded ${usd(order.refundedCents)}. ${lines.join('; ')}. Parcels: ${parcels.join('; ')}.`;
}

function facts(account?: SimAccount): string {
  const now = clock.now();
  const prime = primeStatus(now);
  const orders = ordersOf(account);
  const about = amazon.get().chat.orderId;
  const shown = [
    ...orders.filter(({ id }) => id === about),
    ...orders.filter(({ id }) => id !== about)
  ].slice(0, 6);
  const returns = orders.reduce((sum, order) => sum + order.returns.length, 0);
  return [
    account
      ? `Customer ${account.displayName}, ${account.email ?? 'no email'}.`
      : 'Not signed in: no order can be looked up.',
    `Prime: ${prime.active ? (prime.trial ? 'free trial' : 'member') : prime.paused ? 'on hold, payment failed' : 'no'}.`,
    `${orders.length} orders, ${returns} returns, gift card balance ${usd(amazon.get().giftCents)}.`,
    ...shown.map((order) => describe(order, now))
  ].join('\n');
}

const orderIn = (text: string | undefined, account?: SimAccount): StoredOrder | undefined => {
  const id = /\d{3}-\d{7}-\d{7}/.exec(text ?? '')?.[0];
  const order = id ? orderById(id) : undefined;
  return order && account && order.accountId === account.id ? order : undefined;
};
const itemIn = (text: string | undefined): number => Number(/#(\d+)/.exec(text ?? '')?.[1] ?? 1) - 1;

function abilities(account?: SimAccount): Ability[] {
  const now = clock.now();
  const known = 'text is the order number, then # and the item number, like "113-1234567-1234567 #1"';
  const recentCredit = amazon.get().gifts.some(({ text, at }) => text === CREDIT_TEXT && now - at < 30 * DAY);
  const list: Ability[] = [
    {
      id: 'refund_item',
      what: `Refunds an item without a return, right away. For lost, damaged, wrong or faulty things; for expensive things only when the system shows a problem. ${known}; amount is the refund in dollars.`,
      allow: ({ text, amount }) => {
        const order = orderIn(text, account);
        if (!order?.lines[itemIn(text)]) return 'No such order or item in this account.';
        const left = order.chargedCents + order.giftCents - order.refundedCents;
        if (left <= 0) return 'This order has been refunded completely.';
        return !amount || amount * 100 <= left + 1 || `At most ${usd(left)} is left to refund.`;
      },
      run: ({ text, amount }) => {
        const order = orderIn(text, account);
        if (!order) return '';
        const line = order.lines[itemIn(text)];
        const paid = payBack(
          order.id,
          amount ? amount * 100 : line.unitCents * (line.quantity - line.gone),
          clock.now(),
          `Refund for order ${order.id}`
        );
        return `Amazon refunded ${usd(paid)} for order ${order.id}.`;
      }
    },
    {
      id: 'replace_item',
      what: `Sends the same item again for free, there in two days. ${known}.`,
      allow: ({ text }) => {
        const order = orderIn(text, account);
        const index = itemIn(text);
        const parcel = order?.parcels.find(({ lines }) => lines.includes(index));
        if (!order || !parcel) return 'No such order or item in this account.';
        if (
          amazon
            .get()
            .orders.some(
              ({ replaces, lines }) =>
                replaces === order.id && lines[0].productId === order.lines[index].productId
            )
        )
          return 'A replacement for it was sent already.';
        const lost = lostSince(parcel);
        return (
          !!parcel.deliveredAt || (lost !== undefined && clock.now() > lost) || 'It is still on its way.'
        );
      },
      run: ({ text }) => {
        const order = orderIn(text, account);
        const sent = order && replace(order.id, itemIn(text), 1);
        return sent
          ? `Amazon is sending a free replacement for order ${order.id} (new order ${sent.id}).`
          : '';
      }
    },
    {
      id: 'cancel_order',
      what: 'Cancels everything in an order that has not shipped yet and refunds it. text is the order number.',
      allow: ({ text }) => {
        const order = orderIn(text, account);
        if (!order) return 'No such order in this account.';
        return (
          order.parcels.some((parcel) => canCancel(parcel) && remaining(order, parcel).length > 0) ||
          'Everything in it has shipped.'
        );
      },
      run: ({ text }) => {
        const order = orderIn(text, account);
        const stopped = (order?.parcels ?? []).filter(
          (parcel) => canCancel(parcel) && order && cancelParcel(order.id, parcel.id).ok
        );
        return order ? `Amazon cancelled ${stopped.length} shipment(s) of order ${order.id}.` : '';
      }
    }
  ];
  if (account && !recentCredit)
    list.push({
      id: 'courtesy_credit',
      what: `Puts a small credit on the gift card balance, as an apology for real trouble with a late or failed delivery. amount in dollars, 5 to ${CREDIT_LIMIT / 100}. Never because somebody only asks for it.`,
      allow: ({ amount }) =>
        (!!amount && amount > 0 && amount * 100 <= CREDIT_LIMIT) || `At most ${usd(CREDIT_LIMIT)}.`,
      run: ({ amount = 5 }) => {
        const cents = Math.round(clamp(amount * 100, 1_00, CREDIT_LIMIT));
        amazon.set((s) => {
          s.giftCents += cents;
          s.gifts.unshift({ at: clock.now(), text: CREDIT_TEXT, cents });
        });
        return `Amazon added a courtesy credit of ${usd(cents)} to the account.`;
      }
    });
  return list;
}

const desk: Desk = {
  id: 'amazon.support',
  org: 'Amazon',
  service: 'amazon',
  addresses: ['cs-reply@amazon.com', 'amazon.com'],
  role: 'Amazon customer service. Friendly, scripted, quick; introduces itself with a first name once; solves the case in as few messages as possible. Looks at the order before it promises anything, follows the return policy (30 days, longer for holiday purchases), and does not discuss anything but orders, deliveries, returns, payments, Prime and the account. Business and legal questions are for other departments.',
  facts,
  abilities
};

export function askSupport(text: string): void {
  const clean = text.trim().slice(0, 2000);
  if (!clean) return;
  amazon.set((s) => {
    s.chat.open = true;
    s.chat.lines.push({ from: 'player', text: clean, at: clock.now() });
  });
  schedule('shopping.support.ask', { since: clock.now() }, { in: 2 * SECOND, key: 'shopping.support.ask' });
}

export const startChat = (orderId?: Id): void =>
  amazon.set((s) => {
    const fresh = !s.chat.lines.length || clock.now() - (s.chat.lines.at(-1)?.at ?? 0) > 6 * HOUR;
    s.chat = { lines: fresh ? [] : s.chat.lines, open: true, ...(orderId && { orderId }) };
  });

export const endChat = (): void => amazon.set((s) => void (s.chat = { lines: [], open: false }));

/** Whether somebody looks at the chat right now: then there is no need to ring. */
let watching = 0;
export function watchChat(): Unsubscribe {
  watching++;
  return () => void watching--;
}

export const startSupport = (): Unsubscribe[] => [
  openDesk(desk),
  onTask('shopping.support.ask', async ({ since }) => {
    const { chat } = amazon.get();
    if (chat.lines.at(-1)?.from !== 'player') return;
    amazon.set((s) => void (s.chat.typing = true));
    try {
      const answer = await askDesk(
        desk,
        {
          channel: 'support_chat',
          transcript: chat.lines.slice(-24).map(({ from, text, at }) => ({ from, text, at })),
          situation: `Live chat inside the Amazon app.${chat.orderId ? ` The customer opened it from order ${chat.orderId}.` : ''} One to three short messages.`,
          mustReply: true
        },
        'live'
      );
      const wait = clamp(answer.delayMs, 2 * SECOND, 14 * SECOND);
      schedule(
        'shopping.support.say',
        { messages: answer.messages, actions: answer.actions },
        { in: wait, key: 'shopping.support.say' }
      );
    } catch (error) {
      amazon.set((s) => void (s.chat.typing = false));
      if (!(error instanceof BrainError)) throw error;
      if (clock.now() - since < HOUR) return { retryIn: MINUTE };
    }
  }),
  onTask('shopping.support.say', async ({ messages: [first, ...rest], actions }, { at }) => {
    await carryOut(actions);
    amazon.set((s) => {
      s.chat.typing = rest.length > 0;
      if (first) s.chat.lines.push({ from: 'actor', name: 'Amazon', text: first, at });
    });
    if (!watching && first)
      notify({
        appId: 'amazon',
        title: 'Amazon customer service',
        body: first,
        path: '/chat',
        group: 'amazon-chat',
        at
      });
    if (rest.length)
      schedule(
        'shopping.support.say',
        { messages: rest, actions: [] },
        { at: at + 4 * SECOND, key: 'shopping.support.say' }
      );
  })
];
