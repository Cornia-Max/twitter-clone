import { clock, DAY } from '@/kernel/clock';
import { currentAccount } from '@/world/accounts';
import { openDesk } from '@/world/desks';
import { money, refund, usd } from '@/world/money';
import { allowance, cancelPlan, planOf, subscriptionOf } from './chat/plans';
import { PRODUCTS } from './chat/products';
import { edit, grantCredits, nextTier, orgFacts, orgOfAccount, VENDORS } from './dev/orgs';
import { SUPPORT } from './grants';
import { incidentsOf } from './status';
import type { Ability } from '@/contracts/actors';
import type { SimAccount } from '@/contracts/identity';
import type { Unsubscribe } from '@/contracts/common';
import type { ProductId } from './chat/products';
import type { Vendor } from './dev/orgs';

interface Team {
  product: ProductId;
  vendor?: Vendor;
  org: string;
  addresses: string[];
  role: string;
}

const TEAMS: Team[] = [
  {
    product: 'claude',
    vendor: 'anthropic',
    org: 'Anthropic',
    addresses: [SUPPORT.claude, 'usersafety@anthropic.com', 'anthropic.com', 'mail.anthropic.com'],
    role: "Anthropic's support team for Claude and the Claude Platform. Polite, careful and precise; answers within a day or two, looks at the plan and the API organisation first, explains limits instead of promising exceptions. Plans can be refunded shortly after an accidental purchase; prepaid credits are not refundable, but a billing error on their side is credited."
  },
  {
    product: 'chatgpt',
    vendor: 'openai',
    org: 'OpenAI',
    addresses: [SUPPORT.chatgpt, 'openai.com', 'tm.openai.com'],
    role: "OpenAI's support team for ChatGPT and the API. High volume, friendly and brief, often points to a help article and asks for the organisation ID. Usage tiers rise by themselves with payments; exceptions need a reason. Credits expire after a year and are not refundable, billing errors are credited."
  },
  {
    product: 'gemini',
    vendor: 'google',
    org: 'Google DeepMind',
    addresses: [SUPPORT.gemini, 'gemini-api-support@google.com'],
    role: "Google's support team for the Gemini app and the Gemini API. Formal, follows the process, asks for the project number. Tier upgrades follow the published rules, exceptions go through a request form that they can approve."
  },
  {
    product: 'grok',
    org: 'xAI',
    addresses: [SUPPORT.grok, 'x.ai'],
    role: "xAI's small support team for Grok. Short answers, informal, slow at weekends. Refunds of a plan only shortly after the purchase."
  }
];

/** What a tier really allows and how one gets the next: often what they ask for is there already. */
function tierFacts(vendor: Vendor, accountId?: string): string {
  const { tiers, consoleHost } = VENDORS[vendor];
  const org = orgOfAccount(vendor, accountId);
  const next = org && nextTier(org);
  const now = org && (next ? tiers[tiers.indexOf(next) - 1] : tiers[tiers.length - 1]);
  const allows = ({ name, requestsPerMinute, monthlyCents }: (typeof tiers)[number]): string =>
    `${name}: ${requestsPerMinute.toLocaleString('en-US')} requests a minute, at most ${usd(monthlyCents)} of use a month`;
  return [
    'API use is paid with credits that the customer buys in the console under Billing, never by invoice. A tier costs nothing itself.',
    now &&
      `They have ${allows(now)}. If that covers what they need, say so with the figure; nothing has to be raised.`,
    next &&
      `The next one, ${allows(next)}, comes by itself once ${usd(next.fromCents)} of credits have been bought in total at https://${consoleHost}/settings/billing. Before that it is raised by hand only with a good reason.`
  ]
    .filter(Boolean)
    .join(' ');
}

function facts({ product, vendor }: Team, account: SimAccount | null): string {
  const { host, name } = PRODUCTS[product];
  if (!account && !vendor) return `The writer has no ${name} account.`;
  const sub = subscriptionOf(account);
  const plan = planOf(product, account);
  const { window, week } = allowance(product);
  const org = vendor && VENDORS[vendor];
  const incidents = incidentsOf(PRODUCTS[product].statusHost, 10).slice(0, 4);
  return [
    account
      ? `${name} account ${account.displayName} <${account.email ?? 'no email'}> on ${host}, plan ${plan.name}, ${sub ? `${usd(sub.amountCents)} per ${sub.interval}, ${sub.status}, since ${new Date(sub.startedAt).toDateString()}, next payment ${new Date(sub.nextAt).toDateString()}` : 'not paying'}. Five-hour limit ${Math.round(window * 100)}% used, weekly limit ${Math.round(week * 100)}% used.`
      : `The writer has no ${name} account.`,
    account?.restriction && `The account is ${account.restriction.kind}: ${account.restriction.reason}`,
    vendor && orgFacts(vendor, org ? currentAccount(org.service)?.id : undefined),
    vendor && tierFacts(vendor, org ? currentAccount(org.service)?.id : undefined),
    incidents.length &&
      `Incidents of the last ten days: ${incidents.map(({ title, from, to }) => `${title} (${new Date(from).toUTCString()}, ${Math.round((to - from) / 60_000)} min)`).join('; ')}.`
  ]
    .filter(Boolean)
    .join('\n');
}

function abilities({ product, vendor }: Team, account: SimAccount | null): Ability[] {
  const list: Ability[] = [];
  const org = vendor && orgOfAccount(vendor, currentAccount(VENDORS[vendor].service)?.id);
  if (org) {
    const next = nextTier(org);
    if (next)
      list.push({
        id: 'raise_tier',
        what: `raise the usage tier of the API organisation from its current one to ${next.name} (${next.requestsPerMinute.toLocaleString('en-US')} requests a minute, and at most ${usd(next.monthlyCents)} of use a month)`,
        run: () => {
          edit(org.id, (draft) => void (draft.raisedTo = next.id));
          return `The API organisation ${org.name} is on ${next.name} now.`;
        }
      });
    if (org.purchases.length)
      list.push({
        id: 'credit_billing_error',
        what: 'put API credits back that were lost through a mistake or an outage on your side. amount: dollars, at most 200 and never more than what was bought',
        allow: ({ amount = 0 }) =>
          amount > 0 &&
          amount <= 200 &&
          amount * 100 <= org.purchases.reduce((sum, { cents }) => sum + cents, 0)
            ? true
            : 'between 1 and 200 dollars, and not more than was bought',
        run: ({ amount = 0 }) => {
          grantCredits(org.id, Math.round(amount * 100), 'Credit from support');
          return `${usd(Math.round(amount * 100))} in API credits were added to ${org.name}.`;
        }
      });
  }
  const sub = subscriptionOf(account);
  const payment =
    sub &&
    money
      .get()
      .txns.find(
        (txn) =>
          txn.ref === sub.ref && txn.amountCents < 0 && txn.status !== 'refunded' && txn.status !== 'declined'
      );
  if (sub && payment && clock.now() - payment.at < 14 * DAY)
    list.push({
      id: 'refund_plan',
      what: `cancel the plan and refund the last payment of ${usd(-payment.amountCents)} from ${new Date(payment.at).toDateString()}`,
      run: () => {
        cancelPlan(product);
        refund(payment.id);
        return `The plan was cancelled and ${usd(-payment.amountCents)} are on their way back.`;
      }
    });
  return list;
}

export const startDesks = (): Unsubscribe[] =>
  TEAMS.map((team) => {
    const { product, org, addresses, role } = team;
    const mine = (account?: SimAccount): SimAccount | null => account ?? currentAccount(product);
    return openDesk({
      id: `ailabs.${product}`,
      org,
      service: product,
      addresses,
      role,
      facts: (account) => facts(team, mine(account)),
      abilities: (account) => abilities(team, mine(account))
    });
  });
