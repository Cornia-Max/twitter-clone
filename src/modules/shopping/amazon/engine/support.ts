import { BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { notify } from '@/world/comms';
import { openAccountDesk } from '@/world/account-desk/registry';
import { askDesk, carryOut, openDesk } from '@/world/desks';
import { usd } from '@/world/money';
import { localText } from '../../shared/zone';
import { canClaim, openCase, settle } from './claims';
import { mailRefunded } from './messages';
import { canCancel, cancelParcel, lostSince, orderById, paidPerPiece, remaining, replace } from './orders';
import { primeStatus } from './prime';
import { leftOf, parcelOfLine, returnState, startReturn } from './returns';
import { expected, parcelStatus } from './shipping';
import { amazon } from './state';
import type { Ability } from '@/contracts/actors';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { SimAccount } from '@/contracts/identity';
import type { Desk, DeskAction } from '@/world/desks';
import type { StoredOrder } from './orders';
import type { Parcel } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'shopping.support.ask': { since: number };
    'shopping.support.say': { messages: string[]; actions: DeskAction[] };
  }
}

/** The most somebody in the chat may give away without asking. */
const AUTHORITY = 150_00;
const TOO_MUCH = `Above ${usd(AUTHORITY)} a parcel marked as delivered is not theirs to give away: the claims team decides (open_claim), or the item comes back first (start_return).`;
const isLost = (parcel?: Parcel): boolean => {
  const since = parcel && lostSince(parcel);
  return since !== undefined && clock.now() > since;
};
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
        ? `delivered ${day(status.deliveredAt ?? now)} (${status.history[0].text})${amazon.get().deliveryPhotos ? '; the driver’s photo shows the box there' : ''}${parcel.fate === 'damaged' ? '; the driver noted a crushed box' : ''}`
        : status.stage === 'lost'
          ? 'LOST: no scan since it left the warehouse'
          : `${status.stage}${status.late ? ', LATE' : ''}, promised until ${day(expected(parcel)[1])}`;
    return `${parcel.lines.map((i) => `#${i + 1}`).join(' ')} ${state}`;
  });
  const lines = order.lines.map(
    (line, i) =>
      `#${i + 1} ${line.quantity}x ${line.title.slice(0, 70)} at ${usd(line.unitCents)}, sold by ${line.seller}${line.gone ? `, ${line.gone} already cancelled or returned` : ''}`
  );
  const cases = (order.cases ?? []).map(
    ({ line, at, due, outcome }) =>
      `#${line + 1} claim of ${day(at)}: ${outcome ? `${outcome} by the claims team` : `with the claims team until about ${day(due)}`}`
  );
  return `Order ${order.id}, ${day(order.at)}, paid ${usd(order.chargedCents + order.giftCents)}, refunded ${usd(order.refundedCents)}. ${lines.join('; ')}. Parcels: ${parcels.join('; ')}.${` Claims with the claims team: ${cases.join('; ') || 'none, nobody has opened one'}.`}`;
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
  const claims = orders.flatMap((order) => order.claims ?? []).filter(({ at }) => now - at < 365 * DAY);
  return [
    account
      ? `Customer ${account.displayName}, ${account.email ?? 'no email'}.`
      : 'Not signed in: no order can be looked up.',
    `Prime: ${prime.active ? (prime.trial ? 'free trial' : 'member') : prime.paused ? 'on hold, payment failed' : 'no'}.`,
    `${orders.length} orders, ${returns} returns, gift card balance ${usd(amazon.get().giftCents)}. Refunded within a year without anything coming back: ${claims.length ? `${claims.length} times, ${usd(claims.reduce((sum, { cents }) => sum + cents, 0))} (last ${day(Math.max(...claims.map(({ at }) => at)))})` : 'never'}.`,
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
      what: `Refunds an item right away, and nothing comes back. The company eats this one, so it is for what the system itself shows as lost or crushed, and for cheap things. ${known}; amount is the refund in dollars, leave it out for everything that was paid for the item, tax included.`,
      allow: ({ text, amount }) => {
        const order = orderIn(text, account);
        const line = order?.lines[itemIn(text)];
        if (!order || !line) return 'No such order or item in this account.';
        if (!leftOf(line)) return 'This item was refunded or sent back already.';
        const left = order.chargedCents + order.giftCents - order.refundedCents;
        if (left <= 0) return 'This order has been refunded completely.';
        const cents = amount ? amount * 100 : paidPerPiece(order, line) * leftOf(line);
        if (cents > AUTHORITY && !isLost(parcelOfLine(order, itemIn(text)))) return TOO_MUCH;
        return !amount || amount * 100 <= left + 1 || `At most ${usd(left)} is left to refund.`;
      },
      run: ({ text, amount }) => {
        const order = orderIn(text, account);
        if (!order) return '';
        const index = itemIn(text);
        const at = clock.now();
        const paid = settle(order.id, index, amount ? Math.round(amount * 100) : undefined, at);
        mailRefunded(order, order.lines[index].title, paid, at, !order.txnId);
        return `Amazon refunded ${usd(paid)} for order ${order.id}.`;
      }
    },
    {
      id: 'open_claim',
      what: `Hands a missing, stolen, broken or empty parcel that is worth more than about 100 dollars to the claims team, who decide within two to five days and write to the customer themselves. Say this, promise nothing. ${known}, followed by what the customer says and what they could show (police report number).`,
      allow: ({ text }) => {
        const order = orderIn(text, account);
        if (!order?.lines[itemIn(text)]) return 'No such order or item in this account.';
        return canClaim(order, itemIn(text));
      },
      run: ({ text = '' }) => {
        const order = orderIn(text, account);
        if (!order) return '';
        const due = openCase(order.id, itemIn(text), text);
        return `Amazon opened a claim for order ${order.id}. The claims team decides by ${day(due)}.`;
      }
    },
    {
      id: 'start_return',
      what: `Sets up a return: a driver fetches the item, and the refund follows when it was received and checked. The normal way for anything that is worth money and that the customer has. ${known}.`,
      allow: ({ text }) => {
        const order = orderIn(text, account);
        if (!order?.lines[itemIn(text)]) return 'No such order or item in this account.';
        return (
          returnState(order, itemIn(text)).open ||
          'It cannot go back: not delivered, already gone, or too late.'
        );
      },
      run: ({ text }) => {
        const order = orderIn(text, account);
        const index = itemIn(text);
        const entry =
          order &&
          startReturn(order.id, {
            line: index,
            quantity: leftOf(order.lines[index]),
            reason: 'Item defective or doesn’t work',
            want: 'refund'
          });
        return entry
          ? `Amazon set up a return for order ${order.id}: ${usd(entry.refundCents)} is refunded when the item is back.`
          : '';
      }
    },
    {
      id: 'replace_item',
      what: `Sends the same item again for free. ${known}.`,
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
        if (isLost(parcel)) return true;
        if (!parcel.deliveredAt) return 'It is still on its way.';
        return paidPerPiece(order, order.lines[index]) <= AUTHORITY || TOO_MUCH;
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
  role: 'Amazon customer service: one person on a shift with four chats open at once and a handle time to keep. Friendly, quick, half their sentences come from the script; gives a first name once. They want to close the case in few messages and keep their numbers: every refund without a return counts against them, above about 100 dollars somebody in Risk reads it. They have heard every story. They see only what the system shows, and say so: for a parcel marked delivered they ask to look around and with neighbours, wait two days, and for something expensive they want a police report number and then hand it to the claims team. A customer who has been paid like this before gets a cooler tone and a no. Somebody honest, patient and with a clear case gets help fast; shouting changes nothing. The policy is 30 days, longer for holiday purchases. They discuss orders, deliveries, returns, payments, Prime and the account, nothing else. Customers write to them in the chat or by mail.',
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
  openAccountDesk({
    service: 'amazon',
    domains: ['amazon.com'],
    state: facts,
    place: {
      appId: 'amazon',
      path: '/orders',
      label: 'Your Orders in the Amazon app',
      url: 'https://www.amazon.com/orders'
    },
    asksFor:
      'Nothing: a shopper is no business customer. Orders, refunds, returns and missing parcels are settled in the conversation and by the claims team, whose decision comes in their own mail; nobody else announces or changes it, and there are no papers, no checklist and no file to complete.'
  }),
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
