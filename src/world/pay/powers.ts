import { clock, DAY } from '@/kernel/clock';
import { getActor } from '../actors';
import { receiveSms } from '../comms';
import { activeEmployees } from '../company';
import { credit, money, usd } from '../money';
import { playerName } from '../player';
import { grantPowers } from '../powers';
import { askForMoney, gaveBefore, parseWish, WAY_NAMES, waysFor } from './asks';
import { canBePaid, legalName, waysOf } from './accounts';
import { returned } from './arrive';
import { keepMeans, meansOf } from './means';
import { showBalance, shownAccount } from './shown';
import { pay } from './state';
import { accountLabel, walletAccounts, walletsFor } from './wallets';
import type { Actor, Channel } from '@/contracts/actors';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { MoneyAccount } from '@/contracts/money';
import type { Power } from '../powers';

/** Where numbers cannot be spoken, people send them as a text. */
const SPOKEN: Channel[] = ['call', 'in_person', 'interview'];

const main = (): MoneyAccount | undefined =>
  Object.values(money.get().accounts).find(
    ({ kind, status, owner }) => kind === 'checking' && status === 'active' && owner === 'personal'
  );

/** Money from somebody to one account of the player, named the way that account shows it. */
function payIn(
  actor: Actor,
  account: MoneyAccount,
  cents: Cents,
  note: string,
  ref: string,
  at: Ms
): boolean {
  const name = legalName(actor);
  const txn = credit({
    accountId: account.id,
    amountCents: cents,
    merchant: account.institution === 'chase' ? `Zelle payment from ${name}` : `Payment from ${name}`,
    memo: note.slice(0, 120) || undefined,
    category: 'income',
    ref,
    at
  });
  if (txn) returned(actor.id, cents);
  return !!txn;
}

const lastSeen = (id: Id): boolean => clock.now() - (getActor(id)?.relation.lastContactAt ?? 0) < 60 * DAY;

function source(actor: Actor): Power[] {
  if (!canBePaid(actor)) return [];
  const me = playerName();
  const list: Power[] = [];
  const ways = waysOf(actor);
  const before = gaveBefore(actor.id);
  if (ways.length)
    list.push({
      id: 'give_payment_details',
      when: 'talk',
      weight: 0.1,
      what: `tell ${me} where to send money, when you want to be paid and are fine with giving it to them: they asked where to pay, or you name your price and want it now. The details themselves are added below your message by themselves and only this way they are right, so never write an address, number or link yourself, and say what you say in ordinary words without repeating what stands in text here. You have: ${waysFor(actor)}. Nothing else: with Venmo and Cash App ${me} cannot pay.${before ? ` Last time you gave them ${WAY_NAMES[before.way]}; the same way gives the same details again, "new" in front switches to another account of yours.` : ''} text: the word of one way and then what the money is for, like "${ways[0]}: logo and banner". amount: US dollars you want, 0 if they decide. You may just as well refuse, ask something first, or not trust them.`,
      allow: ({ amount = 0, text }) => {
        const { way } = parseWish(text);
        if (!way) return `text has to begin with one of: ${ways.join(', ')}`;
        if (!ways.includes(way)) return `they have no ${WAY_NAMES[way]}, only ${waysFor(actor)}`;
        if ((way === 'link' || way === 'invoice') && !(amount > 0))
          return `${WAY_NAMES[way]} needs an amount`;
        return amount >= 0 && amount < 5_000_000 ? true : 'that is no amount for this';
      },
      adds: ({ amount = 0, text }, { channel }) => {
        const { way, what, fresh } = parseWish(text);
        const words = way ? askForMoney(actor.id, { way, what, fresh, amountCents: amount * 100 }) : '';
        if (!words || !SPOKEN.includes(channel)) return words;
        const phone = actor.handles.phone;
        receiveSms({ thread: phone ?? actor.name, threadName: actor.name, body: words, actorId: actor.id });
        return '';
      },
      run: ({ amount = 0, text }) => {
        const { way, what } = parseWish(text);
        return way
          ? `${actor.name} told ${me} how to pay them: ${WAY_NAMES[way]}${amount ? `, ${usd(amount * 100)}` : ''}${what ? ` for ${what}` : ''}.`
          : '';
      }
    });
  const got = pay.get().got[actor.id]?.cents ?? 0;
  const account = main();
  if (got > 0 && account && lastSeen(actor.id))
    list.push({
      id: 'send_money_back',
      weight: 0.4,
      what: `send ${me} back money they paid you, all or part of it: it was too much, a mistake, or you do not want it. You still have ${usd(got)} from them. Nobody can force you, and the bank cannot take it back either. amount: US dollars, at most ${(got / 100).toFixed(2)}. text: the note that goes with it.`,
      allow: ({ amount = 0 }) =>
        amount <= 0
          ? 'an amount is needed'
          : Math.round(amount * 100) > got
            ? `they have only ${usd(got)} from ${me}`
            : true,
      run: ({ amount = 0, text = '' }, moment) => {
        const cents = Math.round(amount * 100);
        return payIn(actor, account, cents, text, `returned:${actor.id}`, moment?.at ?? clock.now())
          ? `${actor.name} sent ${usd(cents)} back to ${me}${text ? `: "${text.slice(0, 120)}"` : ''}.`
          : '';
      }
    });
  if (actor.kind === 'persona' && lastSeen(actor.id)) {
    const { account } = shownAccount({ actorId: actor.id });
    list.push({
      id: 'show_own_balance',
      when: 'talk',
      weight: 0.15,
      what: `let ${me} see what is in your own bank account right now, as a card with the real number: ${usd(meansOf(actor.id))} at ${account}. Only when you want that yourself: to prove that you can pay, to show off, to show how little there is, or because they showed you theirs. Entirely up to you: some friends do it without a thought and some people love to show off, others keep it to themselves. The card is added below your message by itself. amount and text stay empty.`,
      adds: (_, { channel }) => {
        const words = showBalance(actor.id);
        if (!SPOKEN.includes(channel)) return words;
        const phone = actor.handles.phone;
        receiveSms({ thread: phone ?? actor.name, threadName: actor.name, body: words, actorId: actor.id });
        return '';
      },
      run: () => `${actor.name} showed ${me} the balance of their own account: ${usd(meansOf(actor.id))}.`
    });
  }
  const [wallet] = walletsFor(actor.id);
  const employee = activeEmployees().some(({ actorId }) => actorId === actor.id);
  const target = wallet && walletAccounts(wallet).find(({ status }) => status === 'active');
  const means = meansOf(actor.id);
  if (wallet && target && !employee && actor.kind === 'persona' && means > 0)
    list.push({
      id: 'pay_into_shared_account',
      weight: 0.4,
      what: `send ${me} money of your own to the account they showed you, from your own bank app: it goes straight to the account on that card, through no link and no other service, and arrives within minutes (this is how people here pay each other back) (${accountLabel(target)}${wallet.askCents ? `; they ask for ${usd(wallet.askCents)}` : ''}${wallet.what ? ` for ${wallet.what}` : ''}): you owe it, buy something from them, or simply want to. You have ${usd(means)} altogether and need it to live. amount: US dollars. text: the note that goes with it.`,
      allow: ({ amount = 0 }) =>
        amount <= 0
          ? 'an amount is needed'
          : Math.round(amount * 100) > means
            ? `they have only ${usd(means)}`
            : true,
      run: ({ amount = 0, text = '' }, moment) => {
        const cents = Math.round(amount * 100);
        keepMeans(actor.id);
        return payIn(actor, target, cents, text, `wallet:${wallet.slug}`, moment?.at ?? clock.now())
          ? `${actor.name} sent ${me} ${usd(cents)}${text ? `: "${text.slice(0, 120)}"` : ''}.`
          : '';
      }
    });
  return list;
}

export const grantPayPowers = (): (() => void) => grantPowers('pay', source, { always: true });
