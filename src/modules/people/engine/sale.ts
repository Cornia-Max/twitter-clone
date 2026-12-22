import { clock, DAY } from '@/kernel/clock';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { getActor, noteAbout } from '@/world/actors';
import { getAgreement } from '@/world/agreements';
import { companies } from '@/world/company';
import { record } from '@/world/journal';
import { playerName } from '@/world/player';
import { waterfall } from './captable';
import { hears } from './investors';
import { funding } from './state';
import { usd } from './words';
import type { Consent } from '@/contracts/shareholders';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Actor } from '@/contracts/actors';
import type { Power } from '@/world/powers';
import type { Sale } from './types';

/* The contract with an investor says what cannot be done without them. Selling the company is the first thing on that list. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Somebody who has a say has not answered yet. */
    'people.saleReminder': { agreementId: Id; round: number };
  }
}

const saleOf = (agreementId: Id): Sale | undefined =>
  funding.get().sales.find((s) => s.agreementId === agreementId);

/** Still to be decided: the contract is on the table or signed, and the shares have not changed hands. */
const isPending = (s: Sale): boolean =>
  ['offered', 'signed'].includes(getAgreement(s.agreementId)?.status ?? '') &&
  !getAgreement(s.agreementId)?.obligations.some(({ status }) => status === 'met');

const split = (companyId: Id, cents: number): Record<string, number> => {
  const company = companies.get().items[companyId];
  return company ? waterfall(company.holders, funding.get().safes, cents) : {};
};

function askForSale(input: Omit<Sale, 'votes'>): void {
  const company = companies.get().items[input.companyId];
  if (!company || saleOf(input.agreementId)) return;
  const preferred = new Set(
    company.holders.filter((h) => h.class === 'preferred' && h.shares > 0).map(({ name }) => name)
  );
  const seen = new Set<string>();
  const votes = funding
    .get()
    .deals.filter((d) => d.companyId === input.companyId && d.status === 'closed' && d.kind === 'priced')
    .filter((d) => preferred.has(d.investorName) && !seen.has(d.investorId) && seen.add(d.investorId))
    .map((d) => ({ investorId: d.investorId, name: d.investorName, answer: 'open' as const }));
  if (!votes.length) return;
  funding.set((s) => void (s.sales = [...s.sales, { ...input, votes }].slice(-20)));
  remind(input.agreementId, 0, input.at);
}

function remind(agreementId: Id, round: number, at: Ms): void {
  const sale = saleOf(agreementId);
  if (!sale || !isPending(sale)) return;
  const parts = split(sale.companyId, sale.cents);
  const name = companies.get().items[sale.companyId]?.name;
  for (const vote of sale.votes.filter(({ answer }) => answer === 'open')) {
    const put = investedBy(vote.investorId);
    hears(
      [vote.investorId],
      `${round ? `Still waiting for their answer: ` : ''}${sale.buyer} wants to buy all of ${name} for ${usd(sale.cents)}. They would get ${usd(parts[vote.name] ?? 0)} for the ${usd(put.cents)} they put in${put.since ? ` ${Math.max(1, Math.round((at - put.since) / DAY))} days ago` : ''}. By their contract ${playerName()} cannot sell without their consent.`,
      DAY
    );
  }
  if (round < 8)
    schedule(
      'people.saleReminder',
      { agreementId, round: round + 1 },
      { at: at + 3 * DAY, key: `sale:${agreementId}` }
    );
}

function investedBy(investorId: Id): { cents: number; since?: Ms } {
  const deals = funding.get().deals.filter((d) => d.investorId === investorId && d.status === 'closed');
  return { cents: deals.reduce((sum, d) => sum + d.investCents, 0), since: deals[0]?.closesAt };
}

export function consentTo(agreementId: Id): Consent {
  const votes = saleOf(agreementId)?.votes ?? [];
  const no = votes.find(({ answer }) => answer === 'no');
  if (no) return { state: 'refused', by: no.name, why: no.why ?? '' };
  return { state: votes.some(({ answer }) => answer === 'open') ? 'waiting' : 'free' };
}

function vote(agreementId: Id, investorId: Id, answer: 'yes' | 'no', why: string, at: Ms): string {
  funding.set((s) => {
    const own = s.sales
      .find((o) => o.agreementId === agreementId)
      ?.votes.find((v) => v.investorId === investorId);
    if (own) Object.assign(own, { answer, at, why: why.slice(0, 300) || undefined });
  });
  const sale = saleOf(agreementId);
  const name = companies.get().items[sale?.companyId ?? '']?.name;
  if (consentTo(agreementId).state !== 'waiting') cancelTask(`sale:${agreementId}`);
  const text = `${getActor(investorId)?.name} ${answer === 'yes' ? 'agreed to' : 'refused'} the sale of ${name} to ${sale?.buyer}${why ? `: ${why.slice(0, 240)}` : ''}.`;
  noteAbout(investorId, text, 0);
  record({ text, who: [investorId], weight: answer === 'yes' ? 0.3 : 0.5, at });
  return text;
}

/** They can change their mind until the shares have changed hands. */
export function salePowers(actor: Actor): Power[] {
  return funding
    .get()
    .sales.filter(isPending)
    .flatMap((sale): Power[] => {
      const own = sale.votes.find((v) => v.investorId === actor.id);
      if (!own) return [];
      const name = companies.get().items[sale.companyId]?.name;
      const put = investedBy(actor.id);
      const facts = `the sale of ${name} to ${sale.buyer} for ${usd(sale.cents)}, of which they would get ${usd(split(sale.companyId, sale.cents)[own.name] ?? 0)} for the ${usd(put.cents)} they put in`;
      const list: Power[] = [];
      if (own.answer !== 'yes')
        list.push({
          id: 'consent_to_sale',
          weight: 0.4,
          what: `sign the consent to ${facts}. text: a word on why, or a condition the player has met.`,
          run: ({ text = '' }, moment) =>
            vote(sale.agreementId, actor.id, 'yes', text.trim(), moment?.at ?? clock.now())
        });
      if (own.answer !== 'no')
        list.push({
          id: 'block_sale',
          weight: 0.4,
          what: `refuse the consent to ${facts}. The sale falls through unless they change their mind. text: the reason, and what would change it.`,
          allow: ({ text }) => (text?.trim() ? true : 'say why'),
          run: ({ text = '' }, moment) =>
            vote(sale.agreementId, actor.id, 'no', text.trim(), moment?.at ?? clock.now())
        });
      return list;
    });
}

export function startSales(): Unsubscribe[] {
  provide('shareholders', { askForSale, consentTo, split });
  return [
    onTask('people.saleReminder', ({ agreementId, round }, task) => remind(agreementId, round, task.at))
  ];
}
