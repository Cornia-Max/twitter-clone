import { BrainError } from '@/brain';
import { clock, DAY, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { askDesk, carryOut, openDesk } from '@/world/desks';
import { adjust, arrange, correct, editAccount, hold } from './billing';
import { homeLoad, permitTitle } from './civic';
import { claimAbilities, claimFacts, insurer } from './insurance';
import { cash, round } from './money';
import * as notices from './notices';
import { lineOutage, outage } from './power';
import { accountsAt, billsOf, hall, isUtility, local, owedOn, providerById, tariffFor } from './state';
import type { Ability } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Desk, DeskAction } from '@/world/desks';
import type { Provider } from './providers';
import type { Account } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'local.chat.ask': { providerId: string };
    'local.chat.answer': { providerId: string; messages: string[]; actions: DeskAction[] };
  }
}

const active = (providerId: string): Account | undefined => {
  const all = accountsAt(providerId);
  // A city has one account for taxes and one for penalties: the one with something open is what people write about.
  return all.find(({ id }) => owedOn(id).length > 0) ?? all[0];
};

function facts(company: Provider): string {
  const account = active(company.id);
  const { dwelling, permits, complaints, policy } = local.get();
  const now = clock.now();
  if (!account || !dwelling)
    return `The player has no account with you${company.id === insurer()?.id ? '. Contents policies are bought in the customer area of your website' : ''}.`;
  const down = outage();
  const line = lineOutage();
  return [
    `Account ${account.number}, ${account.kind}${account.also ? ` and ${account.also}` : ''}, ${dwelling.address}, ${dwelling.place.city}. Status: ${
      {
        active: 'active',
        cut: 'DISCONNECTED for non-payment',
        reconnecting: 'reconnection scheduled',
        closed: 'closed'
      }[account.status]
    }${account.backAt ? ` for ${notices.day(account.backAt)}, ${notices.clockTime(account.backAt)}` : ''}. Autopay ${account.autopay ? 'on' : 'off'}.`,
    ...billsOf(account.id)
      .filter(({ replaced }) => !replaced)
      .slice(0, 4)
      .map(
        (bill) =>
          `Bill ${notices.day(bill.issuedAt)}: ${cash(bill.local?.amount ?? 0, bill.currency)}, due ${notices.day(bill.dueAt)}, ${bill.status}${
            bill.usage
              ? `, ${bill.usage.quantity.toFixed(0)} ${bill.usage.unit} (meter ${bill.usage.previous.toFixed(0)} to ${bill.usage.current.toFixed(0)}, an actual reading${bill.usage.servers > 5 ? `; the load profile shows ${bill.usage.servers.toFixed(0)} kWh of constant load day and night` : ''})`
              : ''
          }${bill.lines.length && !bill.usage ? `: ${bill.lines.map(({ label }) => label).join('; ')}` : ''}${bill.holdUntil && bill.holdUntil > now ? ', on hold' : ''}${bill.dispute ? `, disputed: ${bill.dispute.reason}` : ''}`
      ),
    account.fees.length > 0 &&
      `On the next bill: ${account.fees.map(({ label, amount }) => `${label} ${cash(amount, account.currency)}`).join(', ')}.`,
    account.kind === 'electricity' && tariffFor(account) && `Rate: ${tariffFor(account)?.rate}.`,
    account.kind === 'electricity' &&
      (down
        ? `Outage in the street since ${notices.clockTime(down.startedAt)}: ${down.cause}. Expected back ${notices.clockTime(down.expectedAt)}.`
        : 'No outage known in the street.'),
    account.kind === 'internet' &&
      (line
        ? `The line of the whole street is dead since ${notices.clockTime(line.startedAt)}: ${line.cause}. Expected back ${notices.day(line.expectedAt)}, ${notices.clockTime(line.expectedAt)}.`
        : 'The line to the house tests fine.'),
    company.id === hall()?.id &&
      [
        ...permits.map(
          (permit) =>
            `Permit application (${permitTitle(permit.kind)}): ${permit.status}${permit.reason ? `, ${permit.reason}` : ''}`
        ),
        `Complaints about the address in 90 days: ${complaints.filter(({ at }) => now - at < 90 * DAY).length}. Equipment measured at about ${Math.round(homeLoad().decibels)} dB next door, ${(homeLoad().watts / 1000).toFixed(1)} kW.`
      ].join('\n'),
    policy?.accountId === account.id && claimFacts(account)
  ]
    .filter(Boolean)
    .join('\n');
}

const AGAIN = 90 * DAY;

function abilities(company: Provider): Ability[] {
  const account = active(company.id);
  if (!account || account.status === 'closed') return [];
  const { currency } = account;
  const open = owedOn(account.id);
  const latest = open.find(({ part }) => !part);
  const amount = latest?.local?.amount ?? 0;
  const money = (value: number): string => cash(value, currency);
  const least = account.kind === 'fine' ? 0.3 : 0.6;
  const lateFee = account.fees.find(({ label }) => /late/i.test(label));
  return [
    ...(latest
      ? [
          {
            id: 'investigate_bill',
            what: 'put the newest unpaid bill on hold while you check it, when the player disputes it with a reason that can be checked. text: the reason in one sentence. Takes about two weeks; nothing is due until then.',
            allow: ({ text }: { text?: string }) =>
              !text ? 'say what is disputed' : latest.dispute ? 'this bill was already checked once' : true,
            run: ({ text = '' }: { text?: string }) => {
              hold(latest.id, clock.now() + 14 * DAY, text.trim().slice(0, 240));
              return `The bill over ${money(amount)} is on hold until ${notices.day(clock.now() + 14 * DAY)} while it is checked.`;
            }
          },
          {
            id: 'correct_bill',
            what: `replace the newest unpaid bill (${money(amount)}) by a lower one. Only when something on it is provably wrong or, for a penalty, when there are real grounds for mitigation. amount: the new total in ${currency}, at least ${money(amount * least)}. text: the reason as it will be printed, a few words.`,
            allow: ({ amount: next, text }: { amount?: number; text?: string }) =>
              !text
                ? 'a correction needs a reason'
                : next === undefined || next < amount * least || next >= amount
                  ? `it can only be between ${money(amount * least)} and ${money(amount)}`
                  : latest.lines.some(({ section }) => section === 'Adjustments')
                    ? 'this bill was corrected once already'
                    : true,
            run: ({ amount: next = amount, text = 'Correction' }: { amount?: number; text?: string }) => {
              const bill = correct(latest.id, round(next, currency), text.trim().slice(0, 60));
              if (bill) notices.ready(account, bill, clock.now());
              return `The bill was replaced by one over ${money(next)}.`;
            }
          },
          {
            id: 'extend_due_date',
            what: 'give the player more time for the newest unpaid bill. amount: days, 3 to 14.',
            allow: () =>
              (latest.holdUntil ?? 0) > clock.now()
                ? 'there is an extension already'
                : account.status !== 'active'
                  ? 'the service is already disconnected'
                  : true,
            run: ({ amount: days = 7 }: { amount?: number }) => {
              const until = Math.max(clock.now(), latest.dueAt) + Math.min(14, Math.max(3, days)) * DAY;
              hold(latest.id, until);
              return `The player has until ${notices.day(until)} to pay ${money(amount)}.`;
            }
          },
          {
            id: 'payment_plan',
            what: `spread everything that is owed (${money(open.reduce((all, { local: printed }) => all + (printed?.amount ?? 0), 0))}) over monthly instalments, first one within two days. amount: number of months, 2 to 12.`,
            allow: () => (open.some(({ part }) => part) ? 'there is a payment arrangement already' : true),
            run: ({ amount: months = 4 }: { amount?: number }) => {
              const plan = arrange(account.id, months);
              return typeof plan === 'string'
                ? `No arrangement was made: ${plan}.`
                : `A payment arrangement of ${plan.length} instalments of ${money(plan[0].local?.amount ?? 0)} was set up, the first due ${notices.day(plan[0].dueAt)}.`;
            }
          }
        ]
      : []),
    ...(lateFee
      ? [
          {
            id: 'waive_late_fee',
            what: `take the late fee of ${money(lateFee.amount)} off the next bill. Usually once a year, when asked politely.`,
            run: () => {
              editAccount(
                account.id,
                (draft) => void (draft.fees = draft.fees.filter(({ label }) => label !== lateFee.label))
              );
              return `The late fee of ${money(lateFee.amount)} was removed.`;
            }
          }
        ]
      : []),
    ...(isUtility(account.kind)
      ? [
          {
            id: 'credit_next_bill',
            what: `credit the next bill after a failure of yours, like an outage of more than four hours. amount: in ${currency}, at most ${money(Math.max(5, (billsOf(account.id)[0]?.local?.amount ?? 0) * 0.15))}.`,
            allow: ({ amount: value }: { amount?: number }) =>
              !value || value > Math.max(5, (billsOf(account.id)[0]?.local?.amount ?? 0) * 0.15)
                ? 'more than you may credit'
                : account.fees.some(({ amount: fee }) => fee < 0) ||
                    billsOf(account.id).some(
                      ({ lines, issuedAt }) =>
                        clock.now() - issuedAt < AGAIN &&
                        lines.some(({ label }) => label === 'Goodwill credit')
                    )
                  ? 'a credit was given in the last three months'
                  : true,
            run: ({ amount: value = 0 }: { amount?: number }) => {
              adjust(account.id, 'Goodwill credit', -round(value, currency));
              return `A credit of ${money(value)} goes on the next bill.`;
            }
          }
        ]
      : []),
    ...claimAbilities(account)
  ];
}

const deskFor = (company: Provider): Desk => ({
  id: `local.${company.id}`,
  org: company.name,
  addresses: [company.mail, company.domain],
  phone: company.phone,
  role: company.authority
    ? 'the customer counter. Applies the rules, knows the file, works office hours, is polite and does not bend.'
    : 'customer service. Sees the account and meter, follows company policy, does not know what is wrong in the building of the customer, and never invents a visit or a refund that is not among its actions.',
  real: !company.domain.endsWith('.example'),
  service: `local-${company.id}`,
  facts: () => facts(company),
  abilities: () => abilities(company)
});

const opened = new Map<string, Unsubscribe>();
/** Every company with an account of the player has somebody who answers. Cheap: called with every change of accounts. */
export function openDesks(): void {
  const ids = new Set(
    [
      ...Object.values(local.get().accounts).map(({ providerId }) => providerId),
      hall()?.id,
      insurer()?.id
    ].filter((id): id is string => !!id)
  );
  for (const id of ids) {
    const company = providerById(id);
    if (company && !opened.has(id)) opened.set(id, openDesk(deskFor(company)));
  }
}

/* --------------------------------------------------- chat in the portal ------------------------------------------- */

export interface ChatMessage {
  id: Id;
  from: 'player' | 'agent';
  text: string;
  at: Ms;
}
interface Thread {
  messages: ChatMessage[];
  /** Somebody is typing from then on. */
  dueAt: Ms | null;
  /** Nobody could be reached; it is tried again by itself. */
  waiting?: boolean;
}

export const chats = createSlice('localChat', () => ({ threads: {} as Record<string, Thread> }), {
  compact: (s) => ({
    threads: Object.fromEntries(
      Object.entries(s.threads).map(([id, thread]) => [
        id,
        { ...thread, messages: thread.messages.slice(-80) }
      ])
    )
  })
});
const talk = (id: string, edit: (thread: Thread) => void): void =>
  chats.set((s) => edit((s.threads[id] ??= { messages: [], dueAt: null })));

export function say(providerId: string, text: string): void {
  const clean = text.trim().slice(0, 3000);
  if (!clean) return;
  talk(
    providerId,
    (thread) => void thread.messages.push({ id: newId('msg'), from: 'player', text: clean, at: clock.now() })
  );
  schedule('local.chat.ask', { providerId }, { in: 3 * SECOND, key: `local:chat:${providerId}` });
}

onTask('local.chat.ask', async ({ providerId }) => {
  const company = providerById(providerId);
  const thread = chats.get().threads[providerId];
  if (!company || thread?.messages.at(-1)?.from !== 'player') return;
  try {
    const { messages, delayMs, actions } = await askDesk(deskFor(company), {
      channel: 'support_chat',
      transcript: thread.messages
        .slice(-24)
        .map(({ from, text, at }) => ({ from: from === 'player' ? 'player' : 'actor', text, at })),
      situation: `Live chat in the customer area of ${company.short}. The player is signed in.`,
      mustReply: true
    });
    const delay = Math.min(90 * SECOND, Math.max(5 * SECOND, delayMs));
    talk(providerId, (draft) => {
      draft.waiting = false;
      draft.dueAt = clock.now() + delay;
    });
    schedule(
      'local.chat.answer',
      { providerId, messages, actions },
      { in: delay, key: `local:answer:${providerId}` }
    );
    return undefined;
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    talk(providerId, (draft) => void (draft.waiting = true));
    return { retryIn: 5 * MINUTE };
  }
});

onTask('local.chat.answer', async ({ providerId, messages, actions }, { at }) => {
  await carryOut(actions);
  talk(providerId, (thread) => {
    thread.messages.push(
      ...messages.map((text, i) => ({ id: newId('msg'), from: 'agent' as const, text, at: at + i * SECOND }))
    );
    thread.dueAt = null;
  });
});
