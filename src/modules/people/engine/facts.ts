import { clock, DAY } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { agreements } from '@/world/agreements';
import { inHomeTime } from '@/world/brief';
import { activeEmployees, currentCompany } from '@/world/company';
import { headlines } from '@/world/headlines';
import { money } from '@/world/money';
import { playerName } from '@/world/player';
import { compact, plural } from '@/ui/format';
import { funding, hiring, memberOf, threads } from './state';
import { loadedCost } from './pay';
import { usd } from './words';
import type { Cents, Id, Ms } from '@/contracts/common';

/** Money of the business that can be spent today. */
export const businessCash = (): Cents =>
  Object.values(money.get().accounts)
    .filter(
      ({ owner, kind, status }) =>
        owner === 'business' && status === 'active' && ['checking', 'savings', 'merchant'].includes(kind)
    )
    .reduce((sum, { balanceCents }) => sum + balanceCents, 0);

const SALES = new Set(['sales', 'payout', 'income']);

export interface Traction {
  cashCents: Cents;
  /** Paid by customers in the last 30 days, and in the 30 before. */
  revenueCents: Cents;
  revenueBeforeCents: Cents;
  /** Everything that went out in 30 days, without transfers. */
  spentCents: Cents;
  burnCents: Cents;
  runwayMonths: number;
  headcount: number;
}

/** The books of the business, from its real transactions. */
export function traction(now: Ms = clock.now()): Traction {
  const { accounts, txns } = money.get();
  const merchant = Object.values(accounts).some((a) => a.kind === 'merchant' && a.owner === 'business');
  let [revenue, before, spent] = [0, 0, 0];
  for (const t of txns) {
    const age = now - t.at;
    if (age > 60 * DAY) break;
    const account = accounts[t.accountId];
    if (t.status === 'declined' || account?.owner !== 'business') continue;
    // A payout is the same money as the sale, once it reaches the bank.
    if (t.amountCents > 0 && SALES.has(t.category) && !(merchant && t.category === 'payout')) {
      if (age <= 30 * DAY) revenue += t.amountCents;
      else before += t.amountCents;
    } else if (
      t.amountCents < 0 &&
      age <= 30 * DAY &&
      !['transfer', 'investment', 'loan', 'payout'].includes(t.category)
    )
      spent -= t.amountCents;
  }
  const people = activeEmployees();
  // Whoever has just started costs from now on, whatever the last 30 days say.
  const wages = people.reduce((sum, e) => sum + loadedCost(e.salaryCents), 0) / 12;
  const burn = Math.max(0, Math.max(spent, wages) - revenue);
  const cash = businessCash();
  return {
    cashCents: cash,
    revenueCents: revenue,
    revenueBeforeCents: before,
    spentCents: spent,
    burnCents: burn,
    runwayMonths: burn > 0 ? Math.max(0, cash) / burn : Infinity,
    headcount: people.length
  };
}

export const runwayText = (months: number): string =>
  months === Infinity
    ? 'not burning money'
    : months < 1
      ? 'less than a month'
      : plural(Math.floor(months), 'month');

/** What somebody doing their homework finds out about the company without being told. */
export function publicFacts(): string {
  const company = currentCompany();
  if (!company) return `${playerName()} has no registered company.`;
  const social = tryService('social');
  const me = social?.me();
  const repos = tryService('hub')?.repos({ mine: true }) ?? [];
  const sites = (tryService('web')?.projects() ?? []).length;
  const mine = headlines
    .get()
    .items.filter(({ about, at }) => about === 'player' && clock.now() - at < 60 * DAY)
    .slice(0, 5);
  const open = Object.values(hiring.get().jobs).filter(({ status }) => status === 'open');
  const raised = funding.get().deals.filter(({ status }) => status === 'closed');
  return [
    `${company.name} (${company.type}, ${company.status}${company.incorporatedAt ? `, incorporated ${new Date(company.incorporatedAt).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}` : ''}): ${company.description || company.sector}`,
    `Founder: ${playerName()}. ${plural(activeEmployees().length, 'employee')}.`,
    me && `X: @${me.handle}, ${compact(me.followers)} followers.`,
    company.domain && `Website: ${company.domain}.`,
    !company.domain && sites > 0 && `${plural(sites, 'deployed website')}.`,
    repos.length > 0 &&
      `On Hugging Face: ${repos
        .slice(0, 3)
        .map((r) => r.id)
        .join(', ')}.`,
    raised.length > 0 &&
      `Raised so far: ${usd(
        raised.reduce((s, d) => s + d.investCents, 0),
        { compact: true }
      )}.`,
    open.length > 0 && `Hiring: ${open.map(({ title }) => title).join(', ')}.`,
    mine.length > 0 && `In the news: ${mine.map(({ title }) => title).join('; ')}.`,
    !mine.length && 'No press about it.'
  ]
    .filter(Boolean)
    .join('\n');
}

/** Who paid how much in which month, as the statements show it. */
export function customersText(now: Ms = clock.now()): string {
  const { accounts, txns } = money.get();
  const months: string[] = [];
  const paid = new Map<string, Map<string, Cents>>();
  const deposits = new Map<string, { count: number; cents: Cents }>();
  for (const t of txns) {
    if (now - t.at > 100 * DAY) break;
    if (t.status === 'declined' || t.amountCents <= 0 || accounts[t.accountId]?.owner !== 'business')
      continue;
    if (t.category !== 'sales' && t.category !== 'income') continue;
    const month = inHomeTime(t.at, { month: 'long' });
    if (!months.includes(month)) months.unshift(month);
    const day = inHomeTime(t.at, { month: 'short', day: 'numeric' });
    const { count, cents } = deposits.get(day) ?? { count: 0, cents: 0 };
    deposits.set(day, { count: count + 1, cents: cents + t.amountCents });
    const row = paid.get(t.merchant) ?? new Map<string, Cents>();
    row.set(month, (row.get(month) ?? 0) + t.amountCents);
    paid.set(t.merchant, row);
  }
  if (!paid.size) return '';
  const rows = [...paid].sort(([, a], [, b]) => total(b) - total(a));
  const payers = (month: string): number => rows.filter(([, row]) => row.has(month)).length;
  const received = (month: string): Cents => rows.reduce((sum, [, row]) => sum + (row.get(month) ?? 0), 0);
  // The month that is still running says nothing about who left.
  const over = months.filter((month) => month !== inHomeTime(now, { month: 'long' }));
  const lost = over
    .slice(1)
    .flatMap((month, i) =>
      rows.filter(([, row]) => row.has(over[i]) && !row.has(month)).map(([name]) => name)
    );
  return [
    `Customers who paid: ${months.map((month) => `${payers(month)} in ${month}, together ${usd(received(month))}`).join('; ')}.`,
    `Each of them: ${rows
      .slice(0, 30)
      .map(([name, row]) => `${name} ${months.map((month) => usd(row.get(month) ?? 0)).join(' / ')}`)
      .join('; ')}${rows.length > 30 ? `; ${rows.length - 30} more` : ''}.`,
    `Deposits as the bank dates them: ${[...deposits]
      .slice(0, 20)
      .reverse()
      .map(([day, { count, cents }]) => `${day} ${usd(cents)} from ${count}`)
      .join('; ')}.`,
    over.length > 1 &&
      (lost.length
        ? `Paid one month and not the next: ${[...new Set(lost)].slice(0, 8).join(', ')}.`
        : 'Everybody who paid once paid again the month after.')
  ]
    .filter(Boolean)
    .join(' ');
}
const total = (row: Map<string, Cents>): Cents => [...row.values()].reduce((sum, cents) => sum + cents, 0);

/** Nobody shows a stranger the books. They are open to those who are already in or in real talks. */
export const seesBooks = (investorId: Id): boolean =>
  memberOf(investorId)?.investor?.status === 'invested' ||
  funding
    .get()
    .deals.some((d) => d.investorId === investorId && (d.status === 'offered' || d.status === 'signed')) ||
  (threads.get().byId[investorId]?.messages ?? []).filter(({ from }) => from !== 'actor').length > 1;

/** What the books really say. For investors in talks, staff and whoever else gets to see them. */
export function trueNumbers(customers = true): string {
  const t = traction();
  const company = currentCompany();
  const debts = Object.values(agreements.get().items).filter(
    ({ claim }) => claim && (claim.status === 'open' || claim.status === 'sued')
  );
  return [
    `Cash ${usd(t.cashCents)}; paid by customers in the last 30 days ${usd(t.revenueCents)} (30 days before: ${usd(t.revenueBeforeCents)}); spent in 30 days ${usd(t.spentCents)}; burn ${usd(t.burnCents)} a month; runway ${runwayText(t.runwayMonths)}; ${plural(t.headcount, 'employee')}.`,
    customers && customersText(),
    company?.valuationCents && `Last valuation ${usd(company.valuationCents, { compact: true })}.`,
    debts.length > 0 &&
      `Open claims against them: ${debts.map((a) => `${a.counterpartyName} ${usd(a.claim!.amountCents)}`).join(', ')}.`
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * What the business consists of today, for those who work in it. It says what there is none of as well: people who are
 * told nothing about customers make some up.
 */
export function whatThereIs(waiting: number): string {
  const { revenueCents } = traction();
  const list = (names: string[]): string =>
    names.length > 4 ? `${names.slice(0, 4).join(', ')} and ${names.length - 4} more` : names.join(', ');
  const code = (tryService('github')?.mine() ?? []).map(({ fullName }) => fullName);
  const models = (tryService('hub')?.repos({ mine: true }) ?? []).map(({ id }) => id);
  const sites = (tryService('web')?.projects() ?? []).map(({ name }) => name);
  return `All the company has today: ${[
    code.length ? `code on GitHub in ${list(code)}` : 'no repository on GitHub yet',
    models.length > 0 && `on Hugging Face ${list(models)}`,
    sites.length ? `websites ${list(sites)}` : 'no website',
    revenueCents > 0
      ? `customers who paid ${usd(revenueCents)} in the last 30 days`
      : 'no paying customer yet',
    waiting
      ? `${plural(waiting, 'unanswered mail')} from outside`
      : 'no mail or ticket from any customer waiting'
  ]
    .filter(Boolean)
    .join('; ')}. Whatever is not in this list, nobody has seen.`;
}
