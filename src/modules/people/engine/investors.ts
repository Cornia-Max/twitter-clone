import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, rng } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getActor, noteAbout } from '@/world/actors';
import {
  getAgreement,
  meetObligation,
  offerAgreement,
  receivingAccount,
  withdrawAgreement
} from '@/world/agreements';
import { inHomeTime, worldBrief } from '@/world/brief';
import { deliverEmail } from '@/world/comms';
import { companies, currentCompany, saveCompany } from '@/world/company';
import { publishHeadline } from '@/world/headlines';
import { record } from '@/world/journal';
import { credit } from '@/world/money';
import { playerName } from '@/world/player';
import { authorized, fullyDiluted, priceRound } from './captable';
import { publicFacts } from './facts';
import { introduce, nudge, tidy } from './folk';
import { funding, investors, memberOf, members } from './state';
import { addWorkdays, dayAt, momentOf } from './worktime';
import { usd } from './words';
import type { Agreement } from '@/contracts/agreements';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Headline } from '@/world/headlines';
import type { Deal, Investor } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Word got around: somebody with money becomes curious. */
    'people.investorHears': { about: string; count: number; by?: Id };
    'people.closing': { dealId: Id; step: number };
    /** The money has a condition: they look whether it is met before they send it. */
    'people.wire': { dealId: Id };
    /** First of the month: investors expect to hear how it goes. */
    'people.investorUpdate': Record<string, never>;
  }
}

/* ----------------------------------------------------- who has money ---------------------------------------------- */

const INVENT = `You invent people who invest in young companies. They and their firms do not exist: no real investor, no real fund, no name that could be mistaken for one. All different: angels who sold a small company or earned well somewhere, partners and associates of small seed funds, larger venture firms, accelerators. Most are ordinary, a few are difficult, slow or full of themselves.
firm: name of the fund, or "Angel investor".
domain: a plausible web domain of the firm; for angels empty.
minUsd and maxUsd: the checks they write: angels 5,000 to 100,000; accelerators 60,000 to 500,000; seed funds 150,000 to 2,000,000; venture capital 1,000,000 to 15,000,000.
thesis: what they look for, how they decide, what they never touch, one or two concrete sentences.
place: "City, ST" or "City, Country".`;

const Sketch = z.object({
  name: z.string(),
  picture: z.enum(['man', 'woman']),
  age: z.number(),
  place: z.string(),
  headline: z.string(),
  firm: z.string(),
  domain: z.string(),
  role: z.string(),
  kind: z.enum(['angel', 'seed fund', 'venture capital', 'accelerator']),
  minUsd: z.number(),
  maxUsd: z.number(),
  thesis: z.string(),
  voice: z.string().describe('how they write, under 10 words')
});

export async function inventInvestors(
  count: number,
  wish = '',
  lane: 'live' | 'react' = 'react'
): Promise<Id[]> {
  const known = investors().map(({ actor, member }) => `${actor.name}, ${member.investor?.firm}`);
  const { people } = await brain.json({
    task: 'people.investors',
    lane,
    system: INVENT,
    prompt: `${worldBrief({ news: 2 })}\n${count} people${wish ? `, found by searching for: ${JSON.stringify(wish.slice(0, 100))}` : ''}.\n${Array.from({ length: count }, (_, i) => `${i + 1}: ${nudge(`${wish}:${known.length}:${i}`)}`).join('\n')}${known.length ? `\nAlready in this world, not again: ${known.slice(-20).join('; ')}` : ''}`,
    schema: z.object({ people: z.array(Sketch) }),
    maxTokens: 2500
  });
  return people.slice(0, count).flatMap((p) => {
    const domain = p.domain.toLowerCase().replace(/^https?:\/\/|\/.*$/g, '');
    const min = Math.round(clamp(p.minUsd, 1000, 5e7));
    const investor: Investor = {
      firm: tidy(p.firm, 60),
      kind: p.kind,
      role: tidy(p.role, 60),
      minCents: min * 100,
      maxCents: Math.round(clamp(p.maxUsd, min, 1e8)) * 100,
      thesis: tidy(p.thesis, 400),
      status: 'unknown',
      domain
    };
    const local = p.name
      .toLowerCase()
      .replace(/[^a-z ]/g, '')
      .split(' ')[0];
    const met = introduce(p, {
      investor,
      company: investor.firm,
      reach: 2500,
      ...(p.kind !== 'angel' && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain) && { email: `${local}@${domain}` })
    });
    return met ? [met.actor.id] : [];
  });
}

/** What investors do about it is theirs to decide; this only lets them know. */
export function hears(ids: Id[], about: string, within: Ms = 2 * DAY): void {
  if (ids.length) tryService('agency')?.stir({ actorIds: ids, about, within });
}

const setStatus = (id: Id, status: Investor['status'], extra: Partial<Investor> = {}): void =>
  members.set((s) => {
    const investor = s.byId[id]?.investor;
    if (investor) Object.assign(investor, { status, statusAt: clock.now() }, extra);
  });

/** The player wrote to them, or they wrote back. */
export function touched(id: Id): void {
  const investor = memberOf(id)?.investor;
  if (!investor) return;
  if (investor.status === 'unknown') setStatus(id, 'talking');
  if (investor.status === 'invested') members.set((s) => void (s.byId[id].investor!.updatedAt = clock.now()));
}

/* ---------------------------------------------------- what they offer --------------------------------------------- */

const amountIn = (text: string, label: RegExp): number | undefined => {
  const match = new RegExp(
    `(?:${label.source})\\D{0,14}([\\d][\\d,.]*)\\s*(k|m|mm|million|thousand)?\\b`,
    'i'
  ).exec(text);
  if (!match) return undefined;
  const n = Number(match[1].replace(/,/g, '').replace(/\.$/, ''));
  const unit = match[2]?.toLowerCase();
  return n * (unit === 'k' || unit === 'thousand' ? 1e3 : unit ? 1e6 : 1);
};
const percentIn = (text: string, label: RegExp): number | undefined => {
  const match = new RegExp(`(?:${label.source})\\D{0,14}(\\d+(?:\\.\\d+)?)\\s*%`, 'i').exec(text);
  return match ? Number(match[1]) / 100 : undefined;
};
const conditionsIn = (text: string): string | undefined =>
  /conditions?\s*:\s*([\s\S]+)$/i.exec(text)?.[1].trim().slice(0, 600) || undefined;

export interface SafeTerms {
  investCents: Cents;
  capCents: Cents;
  discount?: number;
  conditions?: string;
}
export function readSafe(amount: number | undefined, text: string): SafeTerms | string {
  const cap = amountIn(text, /cap/);
  if (!amount || amount <= 0) return 'say how much is invested';
  if (!cap) return 'the text has to name the valuation cap: "cap $6M, discount 20%"';
  if (cap < amount * 2.5) return 'a cap that low would give away the company';
  const discount = percentIn(text, /discount/);
  return {
    investCents: Math.round(amount) * 100,
    capCents: Math.round(cap) * 100,
    ...(discount && discount < 0.5 && { discount }),
    conditions: conditionsIn(text)
  };
}
export interface RoundTerms {
  investCents: Cents;
  preMoneyCents: Cents;
  optionPool?: number;
  boardSeat: boolean;
  conditions?: string;
}
export function readRound(amount: number | undefined, text: string): RoundTerms | string {
  const pre = amountIn(text, /pre.?money|valuation/);
  if (!amount || amount <= 0) return 'say how much is invested';
  if (!pre) return 'the text has to name the pre-money valuation: "pre-money $12M, pool 10%, board seat"';
  if (pre < amount * 0.8) return 'nobody hands over more than half of the company in one round';
  const pool = percentIn(text, /pool/);
  return {
    investCents: Math.round(amount) * 100,
    preMoneyCents: Math.round(pre) * 100,
    ...(pool && pool <= 0.25 && { optionPool: pool }),
    boardSeat: /board seat/i.test(text) && !/no board seat/i.test(text),
    conditions: conditionsIn(text)
  };
}

/** Why nobody can invest in the company as it is, or null. */
export function investable(): string | null {
  const company = currentCompany();
  if (!company || company.status !== 'active') return 'the player has no active company to invest in';
  if (company.type !== 'C Corporation' && company.type !== 'Public Benefit Corporation')
    return `${company.name} is a ${company.type}: it would have to become a C corporation first`;
  if (fullyDiluted(company.holders) <= 0) return `${company.name} has not issued any founder shares yet`;
  return null;
}
export const openDeal = (investorId: Id): Deal | undefined =>
  funding
    .get()
    .deals.find((d) => d.investorId === investorId && (d.status === 'offered' || d.status === 'signed'));

const dateText = (at: Ms): string => inHomeTime(at, { month: 'long', day: 'numeric', year: 'numeric' });

const safeText = (
  t: SafeTerms,
  company: string,
  state: string,
  investor: string,
  firm: string,
  at: Ms
): string =>
  [
    '# SAFE',
    '**Simple agreement for future equity**',
    `${investor}${firm && !/angel/i.test(firm) ? ` for ${firm}` : ''} (the Investor) pays ${company}, a ${state} corporation (the Company), **${usd(t.investCents)}** (the Purchase Amount) on or about ${dateText(at)}. In return the Investor gets the right to certain shares of the Company on the terms below.`,
    `The **Post-Money Valuation Cap** is ${usd(t.capCents)}.${t.discount ? `\n\nThe **Discount** is ${Math.round(t.discount * 100)}%: the Investor pays ${Math.round((1 - t.discount) * 100)}% of the price new investors pay, if that is better for the Investor than the cap.` : ''}`,
    `## 1. Events\n\n**Equity financing.** When the Company sells preferred stock at a fixed valuation, this SAFE turns into preferred shares. Their number is the Purchase Amount divided by the lower of the cap price and the discount price. At the cap the Investor owns ${((t.investCents / t.capCents) * 100).toFixed(2)}% of the Company right before the new money.\n\n**Liquidity event.** If the Company is sold or goes public first, the Investor receives the Purchase Amount or the value of the shares at the cap, whichever is greater.\n\n**Dissolution.** If the Company shuts down, the Investor is paid back before the common stockholders, as far as there is money.`,
    `## 2. What this is not\n\nA SAFE is not a loan. It bears no interest and has no date on which it must be repaid. Until it converts, the Investor has no votes and is not a stockholder.`,
    `## 3. The Company confirms\n\nIt exists, it may sign this, and its books show its real position.`,
    t.conditions && `## 4. Conditions\n\n${t.conditions}`
  ]
    .filter(Boolean)
    .join('\n\n');

const roundText = (t: RoundTerms, company: string, investor: string, firm: string): string =>
  [
    '# Series Seed Preferred Stock: terms and purchase agreement',
    `${firm || investor} (the Investor) buys preferred stock of ${company} (the Company).`,
    `| | |\n|---|---|\n| Investment | **${usd(t.investCents)}** |\n| Pre-money valuation | ${usd(t.preMoneyCents)}, fully diluted, including converted SAFEs${t.optionPool ? ' and the option pool' : ''} |\n| Post-money valuation | ${usd(t.preMoneyCents + t.investCents)} |\n| Ownership of the Investor | ${((t.investCents / (t.preMoneyCents + t.investCents)) * 100).toFixed(2)}% |\n| Option pool | ${t.optionPool ? `${Math.round(t.optionPool * 100)}% after the round` : 'unchanged'} |\n| Board | ${t.boardSeat ? 'One seat for the Investor' : 'No seat; the Investor may attend meetings'} |`,
    `## Liquidation preference\n\nOne time the investment, without further participation. The Investor may convert to common stock instead.`,
    `## If later shares are cheaper\n\nThe conversion price is adjusted by the broad-based weighted average.`,
    `## Decisions that need the Investor\n\nSelling the Company, issuing shares that rank before these, changing the rights of the preferred stock, taking on debt of more than $250,000.`,
    `## Information\n\nThe Company sends the Investor a short update every month: cash, revenue, what went well, what did not.`,
    `## Closing\n\nThe money is wired within a few business days after the last document is in: this agreement, the amended certificate of incorporation, the board consent, the updated cap table.`,
    t.conditions && `## Conditions\n\n${t.conditions}`
  ]
    .filter(Boolean)
    .join('\n\n');

const VALID: Ms = 10 * DAY;

export function putOffer(
  investorId: Id,
  kind: 'safe' | 'priced',
  amount: number | undefined,
  text: string,
  at = clock.now()
): string {
  const actor = getActor(investorId);
  const investor = memberOf(investorId)?.investor;
  const company = currentCompany();
  const terms = kind === 'safe' ? readSafe(amount, text) : readRound(amount, text);
  if (!actor || !investor || !company || typeof terms === 'string' || investable()) return '';
  const old = openDeal(investorId);
  const name = /angel/i.test(investor.firm) ? actor.name : investor.firm;
  const agreement = offerAgreement({
    kind: 'investment',
    title:
      'capCents' in terms
        ? `SAFE: ${name} invests ${usd(terms.investCents)} in ${company.name}`
        : `Series Seed: ${name} invests ${usd(terms.investCents)} in ${company.name}`,
    counterpartyId: investorId,
    counterpartyName: name,
    counterpartyEmail: actor.handles.email,
    companyId: company.id,
    text:
      'capCents' in terms
        ? safeText(terms, company.legalName || company.name, company.state, actor.name, investor.firm, at)
        : roundText(terms, company.legalName || company.name, actor.name, investor.firm),
    obligations: [
      {
        by: 'counterparty',
        text: `Wire ${usd(terms.investCents)} to the business account of ${company.name}`,
        dueInMs: 16 * DAY,
        check: { kind: 'payment', amountCents: terms.investCents }
      }
    ],
    valueCents: terms.investCents,
    owner: 'people',
    ref: investorId,
    expiresAt: at + VALID,
    ...(old?.status === 'offered' && { previousId: old.agreementId }),
    at
  });
  const deal: Deal = {
    id: newId('deal'),
    companyId: company.id,
    investorId,
    investorName: name,
    kind,
    investCents: terms.investCents,
    ...('capCents' in terms
      ? { capCents: terms.capCents, discount: terms.discount }
      : { preMoneyCents: terms.preMoneyCents, optionPool: terms.optionPool, boardSeat: terms.boardSeat }),
    conditions: terms.conditions,
    agreementId: agreement.id,
    status: 'offered',
    offeredAt: at,
    paperwork: []
  };
  funding.set((s) => {
    if (old?.status === 'offered') s.deals.find((d) => d.id === old.id)!.status = 'dead';
    s.deals.push(deal);
  });
  setStatus(investorId, 'offered');
  return kind === 'safe'
    ? `${name} sent ${company.name} a SAFE over ${usd(terms.investCents)} with a cap of ${usd((terms as SafeTerms).capCents, { compact: true })} for signature.`
    : `${name} sent ${company.name} a term sheet: ${usd(terms.investCents)} at ${usd((terms as RoundTerms).preMoneyCents, { compact: true })} pre-money.`;
}

export function pass(investorId: Id, why: string): string {
  const deal = openDeal(investorId);
  if (deal?.status === 'offered') withdrawAgreement(deal.agreementId, why || undefined);
  setStatus(investorId, 'passed');
  return `${getActor(investorId)?.name} decided not to invest in ${currentCompany()?.name ?? playerName()}${why ? `: ${why.slice(0, 200)}` : ''}.`;
}

/* -------------------------------------------------------- closing ------------------------------------------------- */

const STEPS: Record<Deal['kind'], string[]> = {
  safe: ['Countersigned by the investor', 'Wire instructions confirmed by phone', 'Wire sent'],
  priced: [
    'Lawyers of both sides went through the documents',
    'Board consent signed',
    'Amended certificate of incorporation filed',
    'Cap table confirmed',
    'Wire sent'
  ]
};
export const stepsOf = (deal: Deal): string[] => STEPS[deal.kind];

export const editDeal = (id: Id, recipe: (d: Deal) => void): void =>
  funding.set((s) => {
    const deal = s.deals.find((d) => d.id === id);
    if (deal) recipe(deal);
  });

function onAgreement(agreement: Agreement, event: string, at: Ms): void {
  const deal = funding.get().deals.find((d) => d.agreementId === agreement.id);
  if (!deal) return;
  if (event === 'signed' && deal.status === 'offered') {
    editDeal(deal.id, (d) => {
      d.status = 'signed';
      d.signedAt = at;
    });
    schedule(
      'people.closing',
      { dealId: deal.id, step: 0 },
      { at: stepAt(deal, 0, at), key: `closing:${deal.id}` }
    );
  } else if (
    (event === 'declined' || event === 'expired' || event === 'withdrawn') &&
    deal.status === 'offered'
  ) {
    editDeal(deal.id, (d) => void (d.status = 'dead'));
    setStatus(deal.investorId, event === 'declined' ? 'talking' : 'passed');
    if (event === 'expired')
      hears(
        [deal.investorId],
        `Their offer to ${currentCompany()?.name} ran out: ${playerName()} neither signed nor answered.`
      );
  }
}

/** A working day or two between the steps, at an hour somebody would do it. */
const stepAt = (deal: Deal, step: number, from: Ms): Ms => {
  const r = rng(`${deal.id}:${step}`);
  return momentOf(addWorkdays(dayAt(from), deal.kind === 'safe' ? 1 : r.int(1, 2)), r.float(9.5, 16.5));
};

export function closeDeal(deal: Deal, at: Ms): boolean {
  const company = companies.get().items[deal.companyId];
  const account = receivingAccount({ companyId: deal.companyId });
  if (!company || !account) return false;
  const paid = credit({
    accountId: account.id,
    amountCents: deal.investCents,
    merchant: deal.investorName,
    memo: 'INCOMING WIRE',
    category: 'investment',
    ref: `deal:${deal.id}`,
    at
  });
  if (!paid) return false;
  if (deal.kind === 'safe') {
    funding.set(
      (s) =>
        void s.safes.push({
          holder: deal.investorName,
          investedCents: deal.investCents,
          capCents: deal.capCents,
          discount: deal.discount
        })
    );
    saveCompany({
      ...company,
      // What the last investor thought it is worth, until somebody pays a price per share.
      valuationCents: deal.capCents ?? company.valuationCents,
      holders: [
        ...company.holders,
        { name: deal.investorName, shares: 0, class: 'safe', investedCents: deal.investCents }
      ]
    });
  } else {
    const { safes, paid: prices } = funding.get();
    const round = priceRound(company.holders, safes, {
      investor: deal.investorName,
      investedCents: deal.investCents,
      preMoneyCents: deal.preMoneyCents!,
      optionPool: deal.optionPool,
      protectedPrices: prices
    });
    funding.set((s) => {
      for (const { holder } of s.safes) s.paid[holder] = round.priceCents;
      s.paid[deal.investorName] = round.priceCents;
      s.safes = [];
    });
    saveCompany({
      ...company,
      valuationCents: round.postMoneyCents,
      sharesAuthorized: authorized({ ...company, holders: round.holders }),
      holders: round.holders
    });
    if (round.downRound) {
      const hurt = Object.keys(round.antiDilution);
      record({
        text: `${company.name} raised money at a lower price than before: ${usd(round.postMoneyCents, { compact: true })} after the round. ${hurt.join(', ')} got more shares to make up for it.`,
        public: true,
        weight: 0.6,
        at
      });
    }
  }
  editDeal(deal.id, (d) => {
    d.status = 'closed';
    d.closesAt = at;
  });
  setStatus(deal.investorId, 'invested', { investedCents: deal.investCents, updatedAt: at });
  noteAbout(deal.investorId, `I invested ${usd(deal.investCents)} in ${company.name}.`, 12, 20);
  record({
    text: `${deal.investorName} invested ${usd(deal.investCents)} in ${company.name}${deal.capCents ? ` through a SAFE capped at ${usd(deal.capCents, { compact: true })}` : ` at a valuation of ${usd(deal.preMoneyCents! + deal.investCents, { compact: true })} after the round`}.`,
    who: [deal.investorId],
    weight: 0.55,
    mine: true,
    at
  });
  if (deal.investCents >= 25_000_000)
    publishHeadline({
      title: `${company.name} raises ${usd(deal.investCents, { compact: true })}`,
      facts: `${deal.investorName} invests ${usd(deal.investCents)} in ${company.name} (${company.sector}).${deal.preMoneyCents ? ` The company is valued at ${usd(deal.preMoneyCents + deal.investCents, { compact: true })} including the new money.` : ''}`,
      kind: 'funding',
      about: 'player',
      actorId: deal.investorId,
      importance: clamp(0.02 * Math.log10(deal.investCents / 100_000), 0.02, 0.3),
      tags: ['startups', 'funding'],
      at
    });
  return true;
}

/* ---------------------------------------------------------- news -------------------------------------------------- */

const INTERESTING: Partial<Record<Headline['kind'], number>> = {
  model_release: 1.6,
  product_launch: 1.2,
  milestone: 1.4,
  research: 1.2,
  funding: 1.5,
  crowdfunding: 0.7,
  incorporation: 0.5
};
function onHeadline(h: Headline): void {
  const pull = h.about === 'player' ? (INTERESTING[h.kind] ?? 0) * h.importance : 0;
  if (pull <= 0.02) return;
  const r = rng(h.id);
  const known = investors().filter(({ member }) => member.investor!.status !== 'passed');
  if (known.length && r.chance(clamp(pull * 3, 0, 0.9)))
    hears(
      r.sample(known, Math.min(3, 1 + Math.round(pull * 5))).map(({ actor }) => actor.id),
      h.title
    );
  // A trivial headline moves nobody new; one that everybody talks about brings several within days.
  if (r.chance(clamp(pull * 2.2, 0, 0.95)))
    schedule(
      'people.investorHears',
      { about: `${h.title}. ${h.facts}`, count: clamp(Math.round(1 + pull * 4), 1, 4) },
      { in: r.float(8, 60) * HOUR, key: `hears:${h.id}` }
    );
}

const firstOfNextMonth = (at: Ms): Ms => {
  const day = dayAt(at);
  const next =
    day.month === 12 ? { year: day.year + 1, month: 1, day: 3 } : { ...day, month: day.month + 1, day: 3 };
  return momentOf(next, 10);
};
export const planUpdates = (from: Ms = clock.now()): void =>
  void schedule('people.investorUpdate', {}, { at: firstOfNextMonth(from), key: 'people:investorUpdate' });

export const startInvestors = (): Unsubscribe[] => [
  bus.on('headline', onHeadline),
  bus.on('agreement.changed', ({ agreement, event }) => {
    if (agreement.owner === 'people' && agreement.kind === 'investment')
      onAgreement(agreement, event, agreement.signedAt ?? clock.now());
  }),
  bus.on('linkedin.sent', ({ actorId }) => touched(actorId)),
  bus.on('mail.sent', (email) => {
    for (const { email: address } of email.to)
      for (const { actor } of investors())
        if (actor.handles.email?.toLowerCase() === address.toLowerCase()) touched(actor.id);
  }),
  onTask('people.investorHears', async ({ about, count, by }, task) => {
    if (!brainAvailable('react')) return { retryIn: 3 * HOUR };
    try {
      const ids = await inventInvestors(count);
      const intro = by ? getActor(by)?.name : undefined;
      hears(
        ids,
        intro
          ? `${intro}, whom they trust, recommended ${playerName()} of ${currentCompany()?.name}: ${about}`
          : `They read about ${currentCompany()?.name ?? playerName()} and looked it up: ${about}\n${publicFacts()}`,
        DAY
      );
    } catch (error) {
      if (error instanceof BrainError && waitedFor(task) < 5 * DAY) return { retryIn: HOUR };
      throw error;
    }
  }),
  onTask('people.closing', ({ dealId, step }, task) => {
    const deal = funding.get().deals.find((d) => d.id === dealId);
    if (deal?.status !== 'signed') return;
    const steps = STEPS[deal.kind];
    const last = step >= steps.length - 1;
    if (last && deal.conditions && !deal.released && brainAvailable('react')) {
      schedule('people.wire', { dealId }, { at: task.at, key: `wire:${dealId}` });
      return;
    }
    if (last && !closeDeal(deal, task.at)) {
      // Nowhere to send it to. They ask once a week until there is an account.
      deliverEmail({
        from: {
          name: deal.investorName,
          email: getActor(deal.investorId)?.handles.email ?? 'closing@docusign.net'
        },
        actorId: deal.investorId,
        subject: `Wire for ${currentCompany()?.name}`,
        text: `Hi ${playerName().split(' ')[0]},\n\nour bank could not deliver the wire of ${usd(deal.investCents)}: we have no active business account of ${currentCompany()?.name}. Please open one and we will send it again.\n\n${getActor(deal.investorId)?.name}`,
        category: 'primary',
        provenance: 'fictional',
        at: task.at
      });
      schedule('people.closing', { dealId, step }, { at: task.at + 7 * DAY, key: `closing:${dealId}` });
      return;
    }
    editDeal(dealId, (d) => void d.paperwork.push({ at: task.at, text: steps[step] }));
    if (!last) {
      schedule(
        'people.closing',
        { dealId, step: step + 1 },
        { at: stepAt(deal, step + 1, task.at), key: `closing:${dealId}` }
      );
      return;
    }
    const wire = getAgreement(deal.agreementId)?.obligations[0];
    if (wire) meetObligation(deal.agreementId, wire.id, `${usd(deal.investCents)} arrived`, { at: task.at });
  }),
  onTask('people.investorUpdate', (_, task) => {
    const quiet = investors().filter(
      ({ member }) =>
        member.investor!.status === 'invested' && task.at - (member.investor!.updatedAt ?? 0) > 33 * DAY
    );
    for (const { actor, member } of quiet)
      noteAbout(
        actor.id,
        `I have not heard anything from ${currentCompany()?.name} since ${dateText(member.investor!.updatedAt ?? task.at)}, though I put ${usd(member.investor!.investedCents ?? 0)} into it.`,
        -6
      );
    hears(
      quiet.map(({ actor }) => actor.id),
      `Another month without an update from ${currentCompany()?.name}, a company they have money in.`
    );
    planUpdates(task.at);
  })
];
