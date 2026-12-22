import { brainAvailable, BrainError } from '@/brain';
import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';

import { notify } from '@/world/comms';
import { askDesk, carryOut, openDesk } from '@/world/desks';
import { credit, usd } from '@/world/money';
import {
  brokerage,
  broker,
  cancel,
  cashAccount,
  funds,
  INSTANT_LIMIT,
  orderTitle,
  positionsOf,
  SERVICE
} from './broker';
import { isLive } from './orders';
import type { Desk, DeskAction } from '@/world/desks';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

/** Robinhood support: a chat with somebody who sees the account and can do a few things about it. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'market.support': { chatId: Id };
    'market.supportSays': { chatId: Id; messages: string[]; actions: DeskAction[] };
  }
}

export interface SupportChat {
  id: Id;
  topic: string;
  startedAt: Ms;
  endedAt?: Ms;
  waiting: boolean;
  problem?: string;
  messages: { id: Id; from: 'player' | 'them'; text: string; at: Ms }[];
}

export const support = createSlice(
  'market_support',
  () => ({ chats: [] as SupportChat[], goodwillAt: 0 as Ms }),
  {
    compact: (s) => ({ ...s, chats: s.chats.slice(-20) })
  }
);

/** Small amounts only, and not every week. */
const GOODWILL = 5000;

const desk: Desk = {
  id: 'robinhood.support',
  org: 'Robinhood',
  addresses: ['support@robinhood.com', 'robinhood.com'],
  service: SERVICE,
  role: 'Customer support of Robinhood. Licensed, careful, scripted at first, helpful when the case is clear. They never give investment advice, never undo a filled order because the price moved, and refer tax questions to a tax adviser.',
  facts: () => {
    const own = brokerage();
    if (!own) return 'No brokerage account exists for this person.';
    const money = funds();
    const { orders, lots, transfers } = broker.get();
    const pending = transfers.filter(({ status }) => status === 'pending');
    return [
      `Account ending ${own.number.slice(-4)}, ${own.status}, opened ${own.openedAt ? new Date(own.openedAt).toDateString() : 'not yet'}.`,
      `Cash ${usd(money.cash)}, buying power ${usd(money.buyingPower)}, withdrawable ${usd(money.withdrawable)}.`,
      `Positions: ${
        positionsOf(lots)
          .map((p) => `${p.shares} ${p.symbol}`)
          .join(', ') || 'none'
      }.`,
      `Open orders: ${
        orders
          .filter(isLive)
          .map((o) => `${o.id} ${orderTitle(o)} ${o.symbol} (${o.state})`)
          .join(', ') || 'none'
      }.`,
      `Last orders: ${
        orders
          .slice(-4)
          .map((o) => `${orderTitle(o)} ${o.symbol} ${o.state}${o.note ? ` (${o.note})` : ''}`)
          .join(', ') || 'none'
      }.`,
      `Pending transfers: ${pending.map((t) => `${t.kind} ${usd(t.cents)} settles ${new Date(t.settlesAt).toDateString()}`).join(', ') || 'none'}. Up to ${usd(INSTANT_LIMIT)} of a deposit can be used at once.`
    ].join('\n');
  },
  abilities: () => {
    const cash = cashAccount();
    const live = broker.get().orders.filter(isLive);
    return [
      ...(cash && clock.now() - support.get().goodwillAt > 90 * DAY
        ? [
            {
              id: 'goodwill_credit',
              what: `credit the account for a mistake of Robinhood, up to ${usd(GOODWILL)}. Not for losses or complaints about prices. amount: dollars.`,
              allow: ({ amount }: { amount?: number }) =>
                amount && amount > 0 && amount * 100 <= GOODWILL
                  ? (true as const)
                  : `between $1 and ${usd(GOODWILL)}`,
              run: ({ amount = 0 }: { amount?: number }) => {
                support.set((s) => void (s.goodwillAt = clock.now()));
                credit({
                  accountId: cash.id,
                  amountCents: Math.round(amount * 100),
                  merchant: 'Robinhood credit',
                  category: 'income'
                });
                return `Robinhood credited ${usd(Math.round(amount * 100))}.`;
              }
            }
          ]
        : []),
      ...(live.length
        ? [
            {
              id: 'cancel_order',
              what: 'cancel an order that has not been filled, when the customer asks for it. text: the id of the order.',
              allow: ({ text }: { text?: string }) =>
                live.some(({ id }) => id === text) ? (true as const) : 'no open order has that id',
              run: ({ text = '' }: { text?: string }) => {
                cancel(text, 'at your request');
                return 'The order was cancelled.';
              }
            }
          ]
        : [])
    ];
  }
};

export const currentChat = (): SupportChat | undefined =>
  support.get().chats.findLast(({ endedAt }) => !endedAt);

const edit = (id: Id, change: (chat: SupportChat) => void): void =>
  support.set((s) => {
    const chat = s.chats.find((c) => c.id === id);
    if (chat) change(chat);
  });

export function openChat(topic: string): Id {
  const running = currentChat();
  if (running) return running.id;
  const id = newId('chat');
  support.set((s) => void s.chats.push({ id, topic, startedAt: clock.now(), waiting: false, messages: [] }));
  return id;
}

export function tellSupport(id: Id, text: string): void {
  edit(id, (chat) => {
    chat.messages.push({ id: newId('msg'), from: 'player', text, at: clock.now() });
    chat.waiting = true;
    delete chat.problem;
  });
  schedule('market.support', { chatId: id }, { in: 1200, key: `support:${id}` });
}
export const endChat = (id: Id): void => edit(id, (chat) => void (chat.endedAt = clock.now()));

async function reply(id: Id): Promise<void> {
  const chat = support.get().chats.find((c) => c.id === id);
  if (!chat || chat.endedAt) return;
  const { messages, actions, delayMs } = await askDesk(
    desk,
    {
      channel: 'support_chat',
      transcript: chat.messages.map((m) => ({
        from: m.from === 'player' ? 'player' : 'actor',
        text: m.text,
        at: m.at
      })),
      situation: `The customer opened a chat in the app about: ${chat.topic}.`,
      mustReply: true
    },
    'live'
  );
  schedule('market.supportSays', { chatId: id, messages, actions }, { in: Math.min(delayMs, 25_000) });
}

export const startDesk = (): Unsubscribe[] => [
  openDesk(desk),
  onTask('market.support', async ({ chatId }) => {
    if (!brainAvailable('live')) {
      edit(chatId, (chat) => {
        chat.waiting = false;
        chat.problem = 'We’re having trouble connecting you to someone. Try again later.';
      });
      return;
    }
    try {
      await reply(chatId);
    } catch (error) {
      if (!(error instanceof BrainError)) throw error;
      edit(chatId, (chat) => {
        chat.waiting = false;
        chat.problem =
          error.problem === 'network'
            ? 'You’re offline. Check your connection and try again.'
            : 'We’re having trouble connecting you to someone. Try again later.';
      });
    }
  }),
  onTask('market.supportSays', async ({ chatId, messages, actions }, task) => {
    edit(chatId, (chat) => {
      chat.waiting = false;
      for (const text of messages) chat.messages.push({ id: newId('msg'), from: 'them', text, at: task.at });
    });
    await carryOut(actions);
    if (messages.length)
      notify({
        appId: 'robinhood',
        title: 'Robinhood Support',
        body: messages[0],
        path: '/support/chat',
        group: 'support'
      });
  })
];
