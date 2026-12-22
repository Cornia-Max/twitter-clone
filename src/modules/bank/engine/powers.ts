import { clock, DAY } from '@/kernel/clock';
import { restrictAccount, currentAccount } from '@/world/accounts';
import { money, usd } from '@/world/money';
import { grantPowers } from '@/world/powers';
import { orgOf } from '@/world/orgs';
import { chaseAccounts, isDeposit, nameOf, setAccount } from './accounts';
import { bank } from './state';
import { callLoan } from './loans';
import { chaseMail, secureMessage } from './notice';
import { payPalMail } from './paypal-mail';
import { creditScore } from './score';
import type { Actor } from '@/contracts/actors';
import type { Unsubscribe } from '@/contracts/common';
import type { Power } from '@/world/powers';

/** What a bank can do about a customer it has begun to worry about. */
function chasePowers(): Power[] {
  const now = clock.now();
  const list: Power[] = [];
  const active = chaseAccounts().filter((a) => isDeposit(a) && a.status === 'active');
  if (active.length)
    list.push({
      id: 'restrict_bank_account',
      weight: 0.7,
      what: 'freeze the deposit accounts of this customer until they explain themselves: signs of fraud, sanctions, money that cannot be explained. A drastic step a bank takes only for a concrete reason. text: what the customer is told, one or two sentences with what is needed from them.',
      allow: ({ text }) => (text ? true : 'the customer has to be told why'),
      run: ({ text = '' }, moment) => {
        for (const account of active) setAccount(account.id, { status: 'frozen' });
        secureMessage({
          subject: 'We restricted your accounts',
          text: `${text}\n\nReply to this message with the documents or an explanation. Until then deposits arrive but nothing can be paid.`,
          at: moment?.at,
          mail: true,
          important: true
        });
        return `Chase froze the accounts of the player: ${text}`;
      }
    });
  const callable = Object.values(bank.get().loans).filter(
    (l) => ['current', 'late'].includes(l.status) && (l.covenantMisses >= 2 || l.missed >= 2)
  );
  for (const loan of callable.slice(0, 1))
    list.push({
      id: 'call_in_loan',
      weight: 0.7,
      what: `demand the whole balance of ${loan.name} within ten days, because ${loan.missed >= 2 ? 'payments were missed' : 'the cash covenant was broken again'}. text: the reason as it stands in the letter.`,
      run: ({ text = 'Default under the agreement.' }, moment) => {
        callLoan(loan.id, text, moment?.at);
        return `Chase called in ${loan.name}.`;
      }
    });
  const cards = chaseAccounts().filter((a) => a.kind === 'credit' && a.status === 'active');
  const [card] = cards;
  if (card && creditScore(now) < 600) {
    const least = Math.max(50_000, -card.balanceCents);
    if ((card.creditLimitCents ?? 0) > least)
      list.push({
        id: 'cut_credit_line',
        weight: 0.4,
        what: `lower the limit of ${nameOf(card)} from ${usd(card.creditLimitCents ?? 0)} because the credit file got worse. amount: the new limit in dollars, at least ${Math.ceil(least / 100)}.`,
        allow: ({ amount = 0 }) =>
          amount * 100 >= least && amount * 100 < (card.creditLimitCents ?? 0)
            ? true
            : 'outside of what is possible',
        run: ({ amount = 0 }, moment) => {
          setAccount(card.id, { creditLimitCents: Math.round(amount * 100) });
          chaseMail({
            subject: 'We changed your credit limit',
            text: `The limit of ${nameOf(card)} is now ${usd(Math.round(amount * 100))}. The decision is based on information in your credit report.`,
            at: moment?.at
          });
          return `Chase cut the limit of ${nameOf(card)} to ${usd(Math.round(amount * 100))}.`;
        }
      });
  }
  return list;
}

function payPalPowers(): Power[] {
  const account = currentAccount('paypal');
  if (!account || account.restriction) return [];
  const recent = money
    .get()
    .txns.some(
      (t) => clock.now() - t.at < 60 * DAY && money.get().accounts[t.accountId]?.institution === 'paypal'
    );
  if (!recent) return [];
  return [
    {
      id: 'limit_paypal_account',
      weight: 0.5,
      what: 'limit this account: no sending and no withdrawals until the customer explains unusual activity. PayPal does this quickly when complaints or sudden large sales come in. text: what is needed from the customer.',
      allow: ({ text }) => (text ? true : 'the customer has to be told why'),
      run: ({ text = '' }, moment) => {
        restrictAccount(account.id, {
          kind: 'limited',
          reason: text,
          label: 'PayPal',
          contact: 'service@paypal.com',
          at: moment?.at
        });
        payPalMail({
          subject: 'Your account access is limited',
          text: `${text}\n\nUntil this is resolved you cannot send or withdraw money. Reply to this message.`,
          at: moment?.at,
          important: true
        });
        return `PayPal limited the account of the player: ${text}`;
      }
    }
  ];
}

const domainOf = (actor: Actor): string | undefined => orgOf(actor)?.domain;
export const grantBankPowers = (): Unsubscribe =>
  grantPowers('bank', (actor) => {
    if (actor.kind !== 'org') return [];
    const domain = domainOf(actor);
    return domain === 'chase.com' ? chasePowers() : domain === 'paypal.com' ? payPalPowers() : [];
  });
