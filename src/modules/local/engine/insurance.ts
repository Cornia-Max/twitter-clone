import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { charge, credit, money, usd } from '@/world/money';
import { playerName } from '@/world/player';
import { record } from '@/world/journal';
import { closeAccount, editAccount, issue, openCycle } from './billing';
import { openAccount, providerActor } from './dwelling';
import { currencyOf, perUsd, round, toCents } from './money';
import * as notices from './notices';
import { insurerAt } from './providers';
import { cycleEnd, dateAt, local, providerById } from './state';
import type { Provider } from './providers';
import type {} from '@/contracts/crime';
import type { Ability } from '@/contracts/actors';
import type { Cents, Ms } from '@/contracts/common';
import type { ChargeResult, PaySource } from '@/contracts/money';
import type { Account, Policy } from './state';

export const insurer = (): Provider | undefined => {
  const { dwelling } = local.get();
  return dwelling ? providerById(insurerAt(dwelling.place)) : undefined;
};

const DEDUCTIBLE: Cents = 500_00;
/** Contents of a flat cost about 0.45% of their value a year; a home full of servers is worth more to thieves and fire. */
export function premium(cover: Cents): { amount: number; currency: string } {
  const currency = currencyOf(local.get().dwelling?.place.countryCode ?? 'US');
  return { amount: round(((cover * 0.0045 + 72_00) / 12 / 100) * perUsd(currency), currency), currency };
}

/** The first month is paid at once; the policy holds from then on. */
export function insure(cover: Cents, source: PaySource, at: Ms = clock.now()): ChargeResult {
  const { dwelling, policy } = local.get();
  const company = insurer();
  if (!dwelling || !company || policy)
    return { ok: false, reason: 'not_found', message: 'There is a policy for this home already.' };
  const { amount, currency } = premium(cover);
  const paid = charge({
    source,
    amountCents: toCents(amount, currency),
    merchant: company.short,
    memo: 'Home contents insurance, first month',
    category: 'fees',
    ref: `policy:${dwelling.id}:${at}`,
    at
  });
  if (!paid.ok) return paid;
  const issuerId = providerActor(company).id;
  const account = openAccount({
    kind: 'other',
    providerId: company.id,
    issuerId,
    dwellingId: dwelling.id,
    day: Math.min(28, dateAt(at).day),
    openedAt: at,
    currency,
    fixed: { label: 'Home contents insurance', amount }
  });
  const next: Policy = {
    insurer: company.name,
    insurerId: issuerId,
    number: account.number,
    coverCents: cover,
    deductibleCents: DEDUCTIBLE,
    accountId: account.id,
    since: at
  };
  local.set((s) => void (s.policy = next));
  issue({ account, from: at, to: at, paidAt: at });
  openCycle(account, at);
  notices.write(account, {
    subject: `Welcome to ${company.short}. Your policy ${account.number}`,
    headline: 'You are covered',
    text: [
      `Your belongings at ${dwelling.address} are insured from today against fire, theft, burst pipes, storms and power surges.`,
      `We pay up to ${usd(cover)} per claim. The first ${usd(DEDUCTIBLE)} of every claim is yours.`,
      'To claim, write to us in your account and tell us what happened, when, and what was damaged.'
    ],
    facts: [
      ['Policy', account.number],
      ['Monthly premium', notices.printed(amount, currency)],
      ['Next payment', notices.day(cycleEnd(account, at))]
    ],
    at
  });
  return paid;
}

export function cancelPolicy(at: Ms = clock.now()): void {
  const { policy } = local.get();
  if (!policy) return;
  closeAccount(policy.accountId, at);
  local.set((s) => void (s.policy = null));
}

const damaged = (): string[] => {
  const center = tryService('datacenter');
  return (center?.sites() ?? [])
    .filter(({ kind }) => kind === 'home')
    .flatMap(({ id }) => center?.nodes(id) ?? [])
    .filter(({ status }) => status === 'degraded')
    .map(({ name }) => `${name} is broken`);
};

/** Events the insurer can verify without believing anybody. */
export function verifiable(at: Ms): string[] {
  const { outages } = local.get();
  return [
    ...outages
      .filter(({ endedAt, startedAt }) => at - startedAt < 60 * DAY && (endedAt ?? at) - startedAt > HOUR)
      .map(
        ({ startedAt, endedAt, cause, line }) =>
          `${notices.day(startedAt)}: ${line ? 'internet' : 'power'} outage of ${(((endedAt ?? at) - startedAt) / HOUR).toFixed(1)} hours, cause ${cause}`
      ),
    ...damaged(),
    ...(tryService('crime')?.claim(at) ?? []),
    ...(tryService('emergency')?.reports() ?? [])
      .filter((report) => at - report.at < 60 * DAY)
      .map((report) => `${notices.day(report.at)}: police or fire report ${report.ref}: ${report.text}`)
  ];
}

export const claimFacts = (account: Account): string => {
  const { policy } = local.get();
  if (policy?.accountId !== account.id) return 'No active policy: nothing can be claimed.';
  const events = verifiable(clock.now());
  return [
    `Contents policy ${policy.number} since ${notices.day(policy.since)}, cover ${usd(policy.coverCents)}, deductible ${usd(policy.deductibleCents)}.`,
    `Events you can verify: ${events.length ? events.join('; ') : 'none in the last 60 days'}. Damage without a verifiable event is not paid.`
  ].join(' ');
};

export function claimAbilities(account: Account): Ability[] {
  const { policy } = local.get();
  if (policy?.accountId !== account.id) return [];
  const most = policy.coverCents - policy.deductibleCents;
  const paidAt = (): Ms =>
    money.get().txns.find(({ ref }) => ref?.startsWith(`claim:${policy.number}`))?.at ?? -Infinity;
  return [
    {
      id: 'pay_claim',
      what: `pay out a claim, only for damage caused by one of the events you can verify, after the player said what was damaged and what it is worth. amount: US dollars after the deductible of ${usd(policy.deductibleCents)}, at most ${usd(most)}. text: what is paid for.`,
      allow: ({ amount }) =>
        !verifiable(clock.now()).length
          ? 'no event on record that could have caused damage'
          : account.status !== 'active'
            ? 'the premium is not paid'
            : clock.now() - paidAt() < 60 * DAY
              ? 'a claim was paid less than 60 days ago'
              : !amount || amount * 100 > most
                ? `the payout must be between $1 and ${usd(most)}`
                : true,
      run: ({ amount = 0, text = 'Contents claim' }) => {
        const target = Object.values(money.get().accounts).find(
          ({ kind, owner, status }) => kind === 'checking' && owner === 'personal' && status === 'active'
        );
        if (!target) return 'The player has no bank account the claim could be paid to.';
        const id = newId('claim');
        credit({
          accountId: target.id,
          amountCents: Math.round(amount * 100),
          merchant: policy.insurer,
          memo: text.slice(0, 80),
          category: 'refund',
          ref: `claim:${policy.number}:${id}`,
          at: clock.now()
        });
        record({
          text: `${policy.insurer} paid ${playerName()} ${usd(Math.round(amount * 100))} for a claim: ${text}`,
          who: [policy.insurerId],
          weight: 0.3,
          at: clock.now()
        });
        // Whoever has cost them money costs them more from now on.
        editAccount(account.id, (draft) => {
          if (draft.fixed) draft.fixed.amount = round(draft.fixed.amount * 1.3, draft.currency);
        });
        return `The premium rises by 30% from the next month on. ${usd(Math.round(amount * 100))} was paid into the player's bank account.`;
      }
    }
  ];
}
