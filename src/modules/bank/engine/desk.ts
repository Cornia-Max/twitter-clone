import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { brainAvailable } from '@/brain';
import { newId } from '@/kernel/ids';
import { getActor } from '@/world/actors';
import { customers } from '@/world/account-desk/files';
import { currentCompany } from '@/world/company';
import { fundsOf } from '@/world/papers/facts';
import { orderPaper } from '@/world/papers/make';
import { openDesk, askDesk, carryOut } from '@/world/desks';
import { openAccountDesk } from '@/world/account-desk/registry';
import { liftRestriction, currentAccount } from '@/world/accounts';
import { availableCents, money, usd } from '@/world/money';
import { getPlayer, playerName } from '@/world/player';
import { chaseAccounts, ending, give, isDeposit, nameOf, setAccount, setCard, txnsOf } from './accounts';
import { DISPUTE_REASONS, openDispute, canDispute } from './disputes';
import { isCreditCard, settingsOf } from './credit-card';
import { heldAtDesk } from './hold';
import { dailyLimit } from './payments';
import { chaseMail, chasePush, longDate } from './notice';
import { creditScore, addScoreEvent } from './score';
import { bank } from './state';
import { replaceCard } from './fraud';
import { payPalAccount } from './paypal';
import { openDebts } from './collections';
import type { Ability, TranscriptLine } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';
import type { Desk } from '@/world/desks';
import type { MoneyAccount, Txn } from '@/contracts/money';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'bank.secure': { threadId: Id };
  }
}

const line = (t: Txn): string => `${longDate(t.at)} ${t.merchant} ${usd(t.amountCents)} (${t.status})`;

function chaseFacts(): string {
  const { loans, applications, disputes, overdrafts } = bank.get();
  const accounts = chaseAccounts();
  const company = currentCompany();
  const player = getPlayer();
  return [
    `Customer ${playerName()}${company ? `, owner of ${company.legalName} (${company.status})` : ''}. Credit score ${creditScore()}.`,
    player &&
      `On file to check who is calling by phone (in the app they are signed in): born ${player.birthday}, phone ${player.phone}, lives in ${player.home.city}. Ask for the full name and ONE of these, or the last four digits of a card, before you say or change anything about an account. What they answer has to match what stands here (a date may be said in any way); if it does not, say that it does not match, and after the second time that you cannot go on. Once one thing matches they are who they say: do not ask for another. Which cards and accounts they have you see here yourself (somebody who has lost a card cannot read its digits to you), so ask which one only when there are several, by its kind. If what they talk about does not exist here, tell them so. Never read out what is on file to check them.`,
    ...accounts.map((a) => {
      const last = txnsOf(a.id).slice(0, 4).map(line).join('; ');
      return `${nameOf(a)} ${ending(a)}: balance ${usd(a.balanceCents)}, ${a.status}${isCreditCard(a) ? `, limit ${usd(a.creditLimitCents ?? 0)}, ${usd(availableCents(a))} still available to spend, APR ${(a.aprBps ?? 0) / 100}%, autopay ${settingsOf(a.id).autopay}${noLimitIncrease(a) ? `, a higher limit is not possible: ${noLimitIncrease(a)}` : ''}` : ''}${overdrafts[a.id] ? `, overdrawn since ${longDate(overdrafts[a.id].since)}` : ''}. Last: ${last || 'nothing'}`;
    }),
    // Callers know the digits on their card, not those of the account behind it.
    ...Object.values(money.get().cards)
      .filter((c) => accounts.some((a) => a.id === c.accountId) && !c.label.endsWith('(replaced)'))
      .map(
        (c) =>
          `Card ending ${c.last4} belongs to ${nameOf(accounts.find((a) => a.id === c.accountId)!)}${c.frozen ? ', locked' : ''}`
      ),
    ...Object.values(loans)
      .filter((l) => !['paid', 'closed'].includes(l.status))
      .map(
        (l) =>
          `${l.name}: ${l.status}, ${l.missed} missed, next payment ${usd(l.paymentCents)} on ${longDate(l.nextDueAt)}`
      ),
    ...applications.slice(0, 2).map((a) => `Loan application over ${usd(a.amountCents)}: ${a.status}`),
    ...disputes.slice(0, 3).map((d) => `Dispute over ${usd(d.amountCents)} at ${d.merchant}: ${d.status}`),
    confirmed(),
    heldAtDesk()?.facts
  ]
    .filter(Boolean)
    .join('\n');
}

const refundableFees = (): Txn[] => {
  const own = new Set(chaseAccounts().map((a) => a.id));
  const now = clock.now();
  const { txns } = money.get();
  const waived = new Set(txns.filter((t) => t.ref?.startsWith('waiver:')).map((t) => t.ref!.slice(7)));
  return txns
    .filter(
      (t) =>
        own.has(t.accountId) &&
        t.category === 'fees' &&
        t.amountCents < 0 &&
        now - t.at < 90 * DAY &&
        !waived.has(t.id)
    )
    .slice(0, 5);
};

/** Why the bank does not raise the limit of a card now. */
function noLimitIncrease(card: MoneyAccount): string | undefined {
  const now = clock.now();
  const asked = bank.get().scoreEvents.findLast((e) => e.text.includes('limit increase'));
  if (now - card.openedAt < 60 * DAY)
    return `the card is new, it can be reviewed from ${longDate(card.openedAt + 60 * DAY)}`;
  if (asked && now - asked.at < 180 * DAY)
    return `the last increase was on ${longDate(asked.at)}, one is possible every six months`;
  if (creditScore() < 660) return 'the credit score is below 660';
}

async function sendBankLetter(companyId: Id): Promise<string> {
  const title = 'Bank letter and proof of funds';
  const made = await orderPaper(
    companyId,
    { kind: 'bank_letter', title, issuer: 'JPMorgan Chase Bank, N.A.', brief: '', costCents: 0, waits: 0 },
    null
  );
  if (!made.ok || !made.paper) return 'Chase could not print the bank letter.';
  const { url, sizeBytes } = made.paper;
  chaseMail({
    subject: 'Your bank letter',
    text: 'The letter you asked for is attached. It shows the balances of today. You can pass it on, and it is also in the Company app under Legal.',
    attachments: [{ id: newId('att'), name: `${title}.pdf`, mime: 'application/pdf', sizeBytes, url }]
  });
  return 'Chase issued the bank letter and sent it by mail as a PDF.';
}

/** Bills and contracts of other companies, as they themselves confirm them: nobody has to prove those to the bank. */
function confirmed(): string {
  const bills = Object.values(customers.get().files).flatMap((file) =>
    file.invoices
      .filter(({ status, amountCents }) => status === 'open' && amountCents >= 100_000)
      .map(
        (one) =>
          `${getActor(file.actorId)?.name ?? 'A company'}, ${one.kind} ${one.number} over ${usd(one.amountCents)}, due ${longDate(one.dueAt)}`
      )
  );
  return bills.length
    ? `Open bills of this customer that the companies themselves have confirmed to the bank: ${bills.slice(-5).join('; ')}. For a higher wire limit such a bill is proof enough, the customer does not have to send it again.`
    : '';
}

function chaseAbilities(): Ability[] {
  const accounts = chaseAccounts();
  const list: Ability[] = heldAtDesk()?.abilities ?? [];
  const now = clock.now();
  const fees = refundableFees();
  const goodwill = money
    .get()
    .txns.filter((t) => t.ref?.startsWith('waiver:') && now - t.at < 365 * DAY).length;
  if (fees.length && goodwill < 2)
    list.push({
      id: 'waive_fee',
      what: `refund one fee as a courtesy, at most twice a year and only when the customer asks for it: ${fees.map((t) => `${t.merchant} ${usd(-t.amountCents)} of ${longDate(t.at)}`).join('; ')}. amount: the fee in dollars.`,
      allow: ({ amount }) =>
        fees.some((t) => t.amountCents === -Math.round((amount ?? 0) * 100)) ? true : 'there is no such fee',
      run: ({ amount = 0 }) => {
        const fee = fees.find((t) => t.amountCents === -Math.round(amount * 100))!;
        give(fee.accountId, {
          amountCents: -fee.amountCents,
          merchant: 'COURTESY FEE REFUND',
          memo: fee.merchant,
          category: 'refund',
          ref: `waiver:${fee.id}`
        });
        return `Chase refunded the ${fee.merchant.toLowerCase()} of ${usd(-fee.amountCents)}.`;
      }
    });
  const cards = accounts.filter((a) => isCreditCard(a) && a.status === 'active');
  const [card] = cards;
  if (card) {
    const limit = card.creditLimitCents ?? 0;
    const most = Math.round((limit * (creditScore() >= 720 ? 1.5 : 1.2)) / 10_000) * 100;
    if (!noLimitIncrease(card))
      list.push({
        id: 'raise_card_limit',
        what: `raise the limit of ${nameOf(card)} from ${usd(limit)} after a short review. amount: the new limit in dollars, at most ${most}. The review goes by the yearly income and the rent they state, how they use the card, and what the bank sees in the accounts. It is done at once in the conversation, without pay slips or other papers.`,
        allow: ({ amount = 0 }) =>
          amount * 100 > limit && amount <= most ? true : `between ${limit / 100} and ${most}`,
        run: ({ amount = 0 }) => {
          setAccount(card.id, { creditLimitCents: Math.round(amount * 100) });
          addScoreEvent({ at: clock.now(), kind: 'inquiry', text: 'Chase, credit limit increase' });
          return `Chase raised the limit of ${nameOf(card)} to ${usd(Math.round(amount * 100))}.`;
        }
      });
  }
  const senders = accounts.filter((a) => isDeposit(a) && a.status === 'active');
  if (senders.length)
    list.push({
      id: 'raise_wire_limit',
      what: `raise how much may leave by wire per day, after checking who asks, what it is for and that the money is there. Usual for a business with a contract or an invoice to show; now ${senders.map((a) => `${nameOf(a)} ${ending(a)}: ${usd(dailyLimit('wire', a))}`).join('; ')}. amount: the new daily limit in dollars, up to what the account really holds. text: the last four digits of the account, and "30 days" when it is only for one payment.`,
      allow: ({ amount = 0, text = '' }) => {
        const account = senders.find((a) => text.includes(a.number.slice(-4))) ?? senders[0];
        const cents = Math.round(amount * 100);
        if (cents <= dailyLimit('wire', account)) return 'the limit is already at least that high';
        return cents <= account.balanceCents * 1.05 + 1_000_000
          ? true
          : `the account holds ${usd(account.balanceCents)}; a limit far above that is not given`;
      },
      run: ({ amount = 0, text = '' }) => {
        const account = senders.find((a) => text.includes(a.number.slice(-4))) ?? senders[0];
        const cents = Math.round(amount * 100);
        const until = /30 days/.test(text) ? clock.now() + 30 * DAY : undefined;
        bank.set((s) => void (s.wireLimits[account.id] = { cents, until }));
        const what = `The daily wire limit of ${nameOf(account)} ${ending(account)} is ${usd(cents)}${until ? ` until ${longDate(until)}` : ''} now.`;
        chasePush('Wire limit raised', what, '/transfer/wire');
        return what;
      }
    });
  const company = currentCompany();
  if (company && fundsOf(company)?.accounts.some(({ institution }) => institution === 'chase'))
    list.push({
      id: 'send_bank_letter',
      what: 'issue the bank letter with proof of funds, on the letterhead of the bank with the balances of today, and send it by mail as a PDF the customer can pass on. Done at once and free, whenever they ask for a bank letter, a reference or proof of funds. amount and text: nothing.',
      run: () => sendBankLetter(company.id)
    });
  const own = new Set(accounts.map((a) => a.id));
  const live = Object.values(money.get().cards).filter(
    (c) => own.has(c.accountId) && !c.label.endsWith('(replaced)')
  );
  if (live.length)
    list.push({
      id: 'replace_card',
      what: `close a lost, stolen or misused card and issue a new number. text: the last four digits: ${live.map((c) => c.last4).join(', ')}.`,
      allow: ({ text = '' }) => (live.some((c) => text.includes(c.last4)) ? true : 'no such card'),
      run: ({ text = '' }) => {
        const old = live.find((c) => text.includes(c.last4))!;
        const fresh = replaceCard(old.id);
        return `Chase replaced card ${old.last4} with a new one ending in ${fresh?.last4}.`;
      }
    });
  const frozen = live.filter((c) => c.frozen);
  if (frozen.length)
    list.push({
      id: 'unlock_card',
      what: `unlock a locked card after checking that it is the customer. text: last four digits: ${frozen.map((c) => c.last4).join(', ')}.`,
      run: ({ text = '' }) => {
        const target = frozen.find((c) => text.includes(c.last4)) ?? frozen[0];
        setCard(target.id, { frozen: false });
        return `Chase unlocked card ${target.last4}.`;
      }
    });
  const disputable = accounts
    .flatMap((a) => txnsOf(a.id).filter((t) => t.cardId && canDispute(t.id) === true))
    .slice(0, 6);
  if (disputable.length)
    list.push({
      id: 'open_dispute',
      what: `open a dispute for a card purchase the customer complains about. amount: the exact dollars. text: what they say. Possible: ${disputable.map((t) => `${t.merchant} ${usd(-t.amountCents)}`).join('; ')}.`,
      allow: ({ amount = 0 }) =>
        disputable.some((t) => -t.amountCents === Math.round(amount * 100)) ? true : 'no such purchase',
      run: ({ amount = 0, text = '' }) => {
        const txn = disputable.find((t) => -t.amountCents === Math.round(amount * 100))!;
        openDispute({ txnId: txn.id, rail: 'chase', reason: DISPUTE_REASONS[4], text });
        return `Chase opened a dispute over ${usd(-txn.amountCents)} at ${txn.merchant}.`;
      }
    });
  const held = accounts.filter((a) => a.status === 'frozen' && isDeposit(a) && a.balanceCents >= 0);
  if (held.length)
    list.push({
      id: 'release_account',
      what: `lift the restriction on ${held.map((a) => nameOf(a)).join(', ')} when the documents or the explanation satisfy the review.`,
      run: () => {
        for (const a of held) setAccount(a.id, { status: 'active' });
        return 'Chase lifted the restriction on the account.';
      }
    });
  const debt = openDebts().find((d) => d.original.includes('Chase') && !d.settleForCents);
  if (debt)
    list.push({
      id: 'settle_debt',
      what: `agree that the debt of ${usd(debt.amountCents)} at ${debt.collector} is settled for less when they can pay at once. amount: dollars, at least ${Math.ceil(debt.amountCents / 200)}.`,
      allow: ({ amount = 0 }) =>
        amount * 100 >= debt.amountCents / 2 && amount * 100 < debt.amountCents
          ? true
          : 'at least half, less than all',
      run: ({ amount = 0 }) => {
        bank.set((s) => void (s.debts[debt.id].settleForCents = Math.round(amount * 100)));
        return `The debt of ${usd(debt.amountCents)} can be settled for ${usd(Math.round(amount * 100))}.`;
      }
    });
  return list;
}

export const chaseDesk: Desk = {
  id: 'chase.service',
  org: 'Chase',
  addresses: ['support@chase.com', 'chase.com', 'jpmorgan.com'],
  role: 'customer service of Chase, by secure message, chat and phone. Friendly, brief, by the rules. Never asks for full card numbers, PINs or passwords. Sees the accounts and can do only what is listed; for a loan it points to the application in the app, for investments to J.P. Morgan.',
  facts: chaseFacts,
  abilities: chaseAbilities
};

function payPalFacts(): string {
  const account = payPalAccount();
  const { disputes, paypal } = bank.get();
  return account
    ? `Balance ${usd(account.balanceCents)}, ${account.status}, ${paypal.linked.length} linked cards and banks. Last activity: ${txnsOf(account.id).slice(0, 5).map(line).join('; ') || 'none'}. Cases: ${
        disputes
          .filter((d) => d.rail === 'paypal')
          .slice(0, 3)
          .map((d) => `${d.merchant} ${usd(d.amountCents)} ${d.status}`)
          .join('; ') || 'none'
      }.${currentAccount('paypal')?.restriction ? ` Account limited: ${currentAccount('paypal')!.restriction!.reason}` : ''}`
    : 'This person has no PayPal account.';
}
export const payPalDesk: Desk = {
  id: 'paypal.service',
  org: 'PayPal',
  addresses: ['service@paypal.com', 'paypal.com'],
  role: 'customer service of PayPal. Standardised and polite. Explains fees, limits and Purchase Protection; payments to friends and family are not covered.',
  service: 'paypal',
  facts: payPalFacts,
  abilities: () => {
    const account = currentAccount('paypal');
    return account?.restriction && account.restriction.kind !== 'banned'
      ? [
          {
            id: 'finish_review',
            what: 'end the review of the account when the explanation for the unusual activity is plausible.',
            run: () => {
              liftRestriction(account.id);
              return 'PayPal ended the review and the account works again.';
            }
          }
        ]
      : [];
  }
};

/* ------------------------------------------- chat and secure messages --------------------------------------------- */

const SIGNED_IN = 'The customer is signed in with their PIN, so it is certain who they are.';

const transcriptOf = (messages: { from: 'bank' | 'player'; text: string; at: Ms }[]): TranscriptLine[] =>
  messages
    .slice(-14)
    .map((m) => ({ from: m.from === 'player' ? 'player' : 'actor', text: m.text, at: m.at }));

/** Live chat: answers while the player waits. False when nobody can answer right now. */
export async function chat(text: string): Promise<boolean> {
  bank.set((s) => void s.chat.push({ from: 'player', text, at: clock.now() }));
  return answerChat();
}
export async function answerChat(): Promise<boolean> {
  const { chat: messages } = bank.get();
  if (messages.at(-1)?.from !== 'player') return true;
  if (!brainAvailable('live')) return false;
  try {
    const answer = await askDesk(
      chaseDesk,
      {
        channel: 'support_chat',
        transcript: transcriptOf(messages),
        situation: `Live chat inside the Chase app. ${SIGNED_IN}`,
        mustReply: true
      },
      'live'
    );
    await carryOut(answer.actions);
    bank.set((s) => {
      for (const reply of answer.messages) s.chat.push({ from: 'bank', text: reply, at: clock.now() });
    });
    return answer.messages.length > 0;
  } catch {
    return false;
  }
}

export function writeSecure(threadId: Id, text: string): void {
  bank.set((s) => {
    const thread = s.threads.find((t) => t.id === threadId);
    if (!thread) return;
    thread.messages.push({ from: 'player', text, at: clock.now() });
    thread.awaiting = true;
  });
  schedule(
    'bank.secure',
    { threadId },
    { in: 40 * MINUTE + (threadId.length % 7) * 20 * MINUTE, key: `secure:${threadId}` }
  );
}
onTask('bank.secure', async ({ threadId }) => {
  const thread = bank.get().threads.find((t) => t.id === threadId);
  if (!thread?.awaiting) return;
  if (!brainAvailable('react')) return { retryIn: HOUR };
  const answer = await askDesk(chaseDesk, {
    channel: 'email',
    transcript: transcriptOf(thread.messages),
    situation: `Secure message in the bank's app. ${SIGNED_IN} Subject: ${thread.subject}. Sign with a first name.`,
    mustReply: true
  }).catch(() => null);
  if (!answer) return { retryIn: 30 * MINUTE };
  await carryOut(answer.actions);
  bank.set((s) => {
    const target = s.threads.find((t) => t.id === threadId);
    if (!target) return;
    target.messages.push({ from: 'bank', text: answer.messages.join('\n\n'), at: clock.now() });
    target.awaiting = false;
    target.read = false;
  });
  chasePush('Chase', `New secure message: ${thread.subject}`, `/messages/${threadId}`);
});

export const openDesks = (): (() => void)[] => [
  openDesk(chaseDesk),
  openDesk(payPalDesk),
  openAccountDesk({
    service: 'chase',
    domains: ['chase.com', 'jpmorgan.com'],
    place: { appId: 'bank', path: '/', label: 'the Chase Mobile app', url: 'https://www.chase.com' },
    asksFor:
      'Who they are was checked when the account was opened. Cards, fees, limits, locked accounts and disputes are settled in the conversation, from what the bank sees in the accounts and what the customer states; no papers, no checklist. A higher wire limit: the invoice or contract behind the payment, unless the bank already has it confirmed. A bank letter is issued in the conversation. Loans and new accounts: the application in the Chase app, nowhere else.'
  }),
  openAccountDesk({
    service: 'paypal',
    domains: ['paypal.com'],
    place: { appId: 'paypal', path: '/', label: 'the PayPal app', url: 'https://www.paypal.com' },
    asksFor:
      'An account is confirmed by phone number and a linked bank or card. Only a limited account needs more: an explanation of the activity, and an invoice or proof of delivery for the payments in question.'
  })
];
