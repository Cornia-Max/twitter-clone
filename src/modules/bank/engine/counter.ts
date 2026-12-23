import { clock } from '@/kernel/clock';
import { onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { sheetOf } from '@/world/companies';
import { centsOf, local } from '@/world/companies/money';
import { deliverEmail } from '@/world/comms';
import { openCounters } from '@/world/desks';
import { issueCard, money, openAccount, transfer, usd } from '@/world/money';
import { getPlayer, playerName } from '@/world/player';
import { accountsAt, cardsOf, ending, isDeposit, nameOf, setAccount, setCard, txnsOf } from './accounts';
import { addBankingDays } from './calendar';
import { longDate } from './notice';
import { submitPayment } from './payments';
import type { Ability } from '@/contracts/actors';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { MoneyAccount } from '@/contracts/money';
import type { Desk } from '@/world/desks';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** A card the counter has sent by post lies in the letter box. */
    'bank.cardByPost': { accountId: Id; sign: string };
  }
}

/* A bank of the town that has no app here: NCB in Kingston, a Sparkasse. Its counter opens accounts, hands out cards and
   sends money. The accounts stand in the wallet and among the player's own accounts in the Chase app. */

const slug = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');
const initials = (name: string): string =>
  name
    .split(/\s+/)
    .map((word) => word[0])
    .join('')
    .toLowerCase();

/** What is known of this bank in the country, by the sign over its door: 'National Commercial Bank' is NCB. */
const listed = (sign: string) =>
  sheetOf(getPlayer()?.home.countryCode)?.banks.find(({ id, name }) =>
    [slug(sign), initials(sign)].some((one) => one.startsWith(id) || one.startsWith(slug(name)))
  );
const idOf = (sign: string): string => listed(sign)?.id ?? slug(sign);
/** On a card and in a list of accounts it is 'NCB', whatever stands over the door. */
const shortOf = (sign: string): string => listed(sign)?.name ?? sign;

const line = (account: MoneyAccount): string =>
  `${nameOf(account)} ${ending(account)}, number ${account.number}: ${usd(account.balanceCents)}, ${account.status}, opened ${longDate(account.openedAt)}. Last movements: ${
    txnsOf(account.id)
      .slice(0, 4)
      .map((t) => `${longDate(t.at)} ${t.merchant} ${usd(t.amountCents)}`)
      .join('; ') || 'none'
  }`;

const POST_DAYS = 7;
const inThePost = (accountId: Id) =>
  pendingTasks('bank.cardByPost').find(({ payload }) => payload.accountId === accountId);

function giveCard(accountId: Id, sign: string) {
  return issueCard({ accountId, kind: 'debit', label: `${shortOf(sign)} Debit` });
}

/** 'J$10,000 (about $63)': the first payment in the money of the country, which is what the teller says out loud. */
function firstPayment(sign: string): string {
  const least = listed(sign)?.least;
  const currency = sheetOf(getPlayer()?.home.countryCode)?.currency;
  if (!least || !currency) return '';
  const said = local(least, currency);
  return currency === 'USD'
    ? said
    : `${said} (about ${local(Math.ceil(centsOf(least, currency) / 100), 'USD')})`;
}

/** The player's accounts at other banks that money can come from or go to. */
const elsewhere = (own: MoneyAccount[]): MoneyAccount[] =>
  Object.values(money.get().accounts).filter(
    (one) =>
      isDeposit(one) &&
      one.status === 'active' &&
      one.owner === 'personal' &&
      !own.some(({ id }) => id === one.id)
  );

function counterFacts(sign: string): string {
  const bank = listed(sign);
  const least = firstPayment(sign);
  const accounts = accountsAt(idOf(sign));
  const posted = accounts.map(({ id }) => inThePost(id)).filter((task) => !!task);
  const home = getPlayer()?.home;
  return [
    accounts.length
      ? `${playerName()} is a customer. ${accounts.map(line).join('. ')}.`
      : `${playerName()} has no account at this bank yet.`,
    ...posted.map((task) => `A card is on its way to them by post, there by ${longDate(task.at)}.`),
    home && `They live in ${home.city}, ${home.country}.`,
    `Like every bank they want to see a photo ID and a proof of address, and to hear where the money comes from, before an account is opened.${least ? ` The first payment into it is at least ${least}.` : ''}`,
    bank &&
      `A business account for a company registered in this country is asked for in the Company app, under its bank accounts. The answer takes about ${bank.days} days. ${bank.text}`,
    'Accounts are kept in US dollars. Money comes in by transfer from another bank. Loans are not decided at the counter.'
  ]
    .filter(Boolean)
    .join('\n');
}

const mailOf = (sign: string): string =>
  `service@${idOf(sign)}.${getPlayer()?.home.countryCode.toLowerCase() ?? 'com'}`;
const say = (sign: string, subject: string, text: string): void =>
  void deliverEmail({
    from: { name: sign, email: mailOf(sign) },
    subject,
    text: `${playerName()},\n\n${text}\n\n${sign}`,
    category: 'primary',
    important: true,
    provenance: 'simulated',
    at: clock.now()
  });

/** The first payment comes from their card at another bank, at the counter's own reader: it goes through or it does not. */
function payIn(
  to: MoneyAccount,
  others: MoneyAccount[],
  cents: number,
  sign: string
): { cents: number; said: string } {
  if (!(cents > 0)) return { cents: 0, said: '' };
  const from = others.toSorted((a, b) => b.balanceCents - a.balanceCents)[0];
  if (!from) return { cents: 0, said: ' They have no account elsewhere to pay in from.' };
  const paid = transfer(from.id, to.id, cents, `First payment at ${shortOf(sign)}`);
  return paid.ok
    ? { cents, said: ` ${usd(cents)} came in from ${nameOf(from)} ${ending(from)}.` }
    : { cents: 0, said: ` The first payment of ${usd(cents)} was declined: ${paid.message}` };
}

function counterAbilities(sign: string): Ability[] {
  const own = accountsAt(idOf(sign));
  const list: Ability[] = [];
  const has = (kind: MoneyAccount['kind']): boolean =>
    own.some((one) => one.kind === kind && one.owner === 'personal');
  const kinds = (['checking', 'savings'] as const).filter((kind) => !has(kind));
  if (kinds.length)
    list.push({
      id: 'open_bank_account',
      what: `opens an account for the customer here and now, once they have shown a photo ID and a proof of address and have said where the money comes from. Who cannot or will not show it gets none. A debit card for it comes out of the printer in the same step, for whoever wants one, and what they pay in from an account elsewhere is there at once. text: ${kinds.join(' or ')}, and "with card". amount: the first payment in US dollars they have agreed to make now, 0 for none.${firstPayment(sign) && ` At least ${firstPayment(sign)}.`}`,
      run: ({ text = '', amount = 0 }) => {
        const kind = kinds.find((one) => text.toLowerCase().includes(one)) ?? kinds[0];
        const account = openAccount({
          kind,
          institution: idOf(sign),
          name: `${shortOf(sign)} ${kind} account`
        });
        const card = /card/i.test(text) && giveCard(account.id, sign);
        const paid = payIn(account, elsewhere(own), Math.round(amount * 100), sign);
        say(
          sign,
          'Your new account',
          `your ${kind} account is open.\n\nAccount number: ${account.number}${card ? `\nDebit card: ending in ${card.last4}` : ''}${paid.cents ? `\nFirst payment: ${usd(paid.cents)}` : ''}\n\nTo pay in${paid.cents ? ' more' : ''}, send money from your other bank. In the Chase app it is under Pay & transfer, in the list of your own accounts.`
        );
        return `${sign} opened a ${kind} account for ${playerName()}, ending in ${account.number.slice(-4)}${card ? `, and handed out a debit card for it ending in ${card.last4}` : ''}.${paid.said}`;
      }
    });
  const usable = own.filter((one) => isDeposit(one) && one.status === 'active');
  const withoutCard = usable.filter((one) => !cardsOf(one.id).length && !inThePost(one.id));
  if (withoutCard.length)
    list.push({
      id: 'give_bank_card',
      what: `gives the customer a debit card for ${withoutCard.map((one) => `${nameOf(one)} ${ending(one)}`).join(' or ')}, for cash machines, shops and the web: at once from the printer behind the counter, or by post, in the letter box after ${POST_DAYS} banking days. Whoever says that a card comes by post uses this too, or none is sent. text: the last four digits of the account, and "post" when it is sent.`,
      run: ({ text = '' }) => {
        const account = withoutCard.find(({ number }) => text.includes(number.slice(-4))) ?? withoutCard[0];
        if (/post|mail/i.test(text)) {
          const at = addBankingDays(clock.now(), POST_DAYS, 11);
          schedule('bank.cardByPost', { accountId: account.id, sign }, { at, key: `card:${account.id}` });
          return `${sign} sends a debit card by post. It is there by ${longDate(at)}.`;
        }
        return `${sign} handed out a debit card ending in ${giveCard(account.id, sign).last4}.`;
      }
    });
  const cards = usable.flatMap((one) => cardsOf(one.id)).filter(({ frozen }) => !frozen);
  if (cards.length)
    list.push({
      id: 'replace_bank_card',
      what: `closes a lost or stolen card and hands out a new one. text: the last four digits: ${cards.map(({ last4 }) => last4).join(', ')}.`,
      allow: ({ text = '' }) => (cards.some(({ last4 }) => text.includes(last4)) ? true : 'no such card'),
      run: ({ text = '' }) => {
        const old = cards.find(({ last4 }) => text.includes(last4))!;
        setCard(old.id, { frozen: true, label: `${old.label} (replaced)` });
        const card = issueCard({ accountId: old.accountId, kind: 'debit', label: old.label });
        return `${sign} closed card ${old.last4} and handed out a new one ending in ${card.last4}.`;
      }
    });
  const others = elsewhere(own);
  const full = usable.filter(({ balanceCents }) => balanceCents > 0);
  if (full.length && others.length)
    list.push({
      id: 'send_money_home',
      what: `sends money from ${full.map((one) => `${nameOf(one)} ${ending(one)} with ${usd(one.balanceCents)}`).join(' or ')} to another account of the customer: ${others.map((one) => `${nameOf(one)} ${ending(one)}`).join(', ')}. amount: dollars. text: the last four digits of where it goes.`,
      allow: ({ amount = 0 }) =>
        full.some(({ balanceCents }) => amount > 0 && balanceCents >= amount * 100)
          ? true
          : 'the account does not hold that much',
      run: ({ amount = 0, text = '' }) => {
        const amountCents = Math.round(amount * 100);
        const from = full.find(({ balanceCents }) => balanceCents >= amountCents)!;
        const to = others.find(({ number }) => text.includes(number.slice(-4))) ?? others[0];
        const sent = submitPayment({
          kind: 'external',
          fromId: from.id,
          toId: to.id,
          payee: nameOf(to),
          amountCents
        });
        return typeof sent === 'string'
          ? `${sign} could not send it: ${sent}`
          : `${sign} sent ${usd(amountCents)} to ${nameOf(to)} ${ending(to)}. It is there in one to three banking days.`;
      }
    });
  const empty = own.filter((one) => one.balanceCents === 0 && one.status === 'active');
  if (empty.length)
    list.push({
      id: 'close_bank_account',
      what: `closes an empty account when the customer wants that: ${empty.map((one) => `${nameOf(one)} ${ending(one)}`).join(', ')}. text: its last four digits.`,
      run: ({ text = '' }) => {
        const gone = empty.find(({ number }) => text.includes(number.slice(-4))) ?? empty[0];
        for (const card of cardsOf(gone.id)) setCard(card.id, { frozen: true });
        setAccount(gone.id, { status: 'closed' });
        return `${sign} closed the account ending in ${gone.number.slice(-4)}.`;
      }
    });
  return list;
}

const deskAt = (sign: string): Desk => ({
  id: `bank.counter:${idOf(sign)}`,
  org: sign,
  addresses: [mailOf(sign)],
  role: `the people at the counter of ${sign}`,
  facts: () => counterFacts(sign),
  abilities: () => counterAbilities(sign)
});

export function openBankCounters(): Unsubscribe {
  onTask('bank.cardByPost', ({ accountId, sign }) => {
    const account = money.get().accounts[accountId];
    if (!account || account.status === 'closed' || cardsOf(accountId).length) return;
    const card = giveCard(accountId, sign);
    say(
      sign,
      'Your new card is here',
      `your debit card ending in ${card.last4} came with the post today. It works at once, in shops, at cash machines and on the web, and pays from ${nameOf(account)} ${ending(account)}.`
    );
  });
  return openCounters('bank', deskAt);
}
