import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, hash, rng } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import {
  endAgreement,
  getAgreement,
  giveNotice,
  offerAgreement,
  payObligation,
  receivingAccount,
  signAgreement
} from '@/world/agreements';
import { getActor } from '@/world/actors';
import { currentCompany } from '@/world/company';
import { record } from '@/world/journal';
import { credit, nextRenewal, usd } from '@/world/money';
import { playerName } from '@/world/player';
import { rulesAt } from './country';
import { gridAt } from './grid';
import { factsOf, levelAt } from './market';
import { carrying, pay } from './money';
import {
  cash,
  cents,
  editHolding,
  fullAddress,
  holdingById,
  holdings,
  live,
  local,
  no,
  ok,
  projectById,
  property
} from './state';
import { letter, person, slug } from './voice';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { Holding, Listing, LoanOffer, Pursuit } from '@/contracts/property';
import type { Actor } from '@/contracts/actors';
import type { Power } from '@/world/powers';
import type { Result } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'property.month': { holdingId: Id };
    /** Somebody looks at a building that is for sale. */
    'property.buyer': { holdingId: Id };
    'property.sold': { holdingId: Id; offerId: Id };
    /** Somebody with servers and no hall asks around. */
    'property.tenant': { holdingId: Id };
    /** A cooling unit breaks, and is repaired. */
    'property.cooler': { holdingId: Id; repaired?: boolean };
  }
}
const MONTH: Ms = 30 * DAY;

export function takeOver({
  pursuit,
  listing,
  price,
  source,
  loan,
  owedCents,
  at
}: {
  pursuit: Pursuit;
  listing: Listing;
  price: number;
  source: PaySource | null;
  loan?: LoanOffer;
  owedCents: Cents;
  at: Ms;
}): Holding {
  const owned = listing.deal === 'sale';
  const worth = owned ? price : (price * 12) / rulesAt(listing.place).capRate;
  const nextAt = nextRenewal(at, 'month');
  const holding: Holding = {
    id: newId('holding'),
    title: listing.address,
    tenure: owned ? 'owned' : 'leased',
    listing: structuredClone(listing),
    agreementId: pursuit.agreementId,
    since: at,
    paidCents: owned ? cents(price, listing.currency) : 0,
    rentCents: owned ? 0 : cents(price, listing.currency),
    ...carrying(listing, worth),
    payWith: source,
    nextAt,
    owedCents,
    known: [...pursuit.known],
    grid: gridAt(listing),
    complaints: [],
    tenants: []
  };
  if (loan?.amountCents) holding.loan = runLoan(loan, holding, at);
  property.set((s) => void (s.holdings[holding.id] = holding));
  schedule('property.month', { holdingId: holding.id }, { at: nextAt, key: `property:month:${holding.id}` });
  return holding;
}

function runLoan(loan: LoanOffer, { listing }: Holding, at: Ms): LoanOffer {
  const { amountCents = 0, aprPct = 7, years = 20, monthlyCents = 0 } = loan;
  const agreement = offerAgreement({
    kind: 'loan',
    title: `Mortgage: ${listing.address}`,
    counterpartyId: loan.officerId,
    counterpartyName: loan.lender,
    companyId: currentCompany()?.id,
    text: `# Mortgage\n\n**Lender:** ${loan.lender}\n**Borrower:** ${currentCompany()?.name ?? playerName()}\n**Security:** ${factsOf(listing)}\n\n${usd(amountCents)} at ${aprPct.toFixed(2)} % over ${years} years, paid out at closing.\n\nInstalments of ${usd(monthlyCents)} a month. If one is more than 30 days late, the lender may call the whole loan and sell the property.`,
    obligations: [
      {
        by: 'player',
        text: 'Pay the monthly instalment',
        dueInMs: MONTH,
        everyMs: MONTH,
        times: years * 12,
        check: { kind: 'payment', amountCents: monthlyCents }
      }
    ],
    cureMs: 30 * DAY,
    owner: 'property',
    ref: loan.id,
    at
  });
  // It is part of the closing, signed together with the deed.
  signAgreement(agreement.id, playerName(), at);
  return { ...loan, status: 'running', owedCents: amountCents, agreementId: agreement.id };
}

/* -------------------------------------------------------- monthly ------------------------------------------------- */

/** Pays an instalment or a rent that is due, from the account on file. */
function settleDue(agreementId: Id | undefined, source: PaySource | null, at: Ms): void {
  const agreement = agreementId ? getAgreement(agreementId) : undefined;
  if (agreement?.status !== 'signed' || !source) return;
  for (const duty of agreement.obligations)
    if (
      duty.by === 'player' &&
      duty.everyMs &&
      duty.status !== 'met' &&
      duty.dueAt &&
      duty.dueAt <= at + 2 * DAY
    )
      payObligation(agreement.id, duty.id, source, Math.min(at, duty.dueAt));
}
/** A few days before contracts fall due they are paid, if the money is there. */
export function payDue(at: Ms): void {
  for (const { agreementId, loan, payWith, tenure } of holdings()) {
    if (tenure === 'leased') settleDue(agreementId, payWith, at);
    settleDue(loan?.agreementId, payWith, at);
  }
}

onTask('property.month', ({ holdingId }, { at }) => {
  const holding = holdingById(holdingId);
  if (!holding || !live(holding)) return;
  const due = holding.taxCents + holding.insuranceCents + holding.owedCents;
  const paid = pay({
    source: holding.payWith,
    amountCents: due,
    merchant: `${rulesAt(holding.listing.place).propertyTax(holding.listing.place).name} and insurance`,
    memo: holding.title,
    category: 'taxes',
    at
  });
  const nextAt = nextRenewal(at, 'month', holding.since);
  editHolding(holdingId, (h) => {
    h.owedCents = paid.ok ? 0 : due;
    h.nextAt = nextAt;
  });
  if (!paid.ok) {
    const months = due / Math.max(1, holding.taxCents + holding.insuranceCents);
    const hall = tryService('locality')?.townHall(holding.listing.place);
    if (months > 12 && holding.tenure === 'owned')
      return loseIt(
        holdingId,
        `${hall?.name ?? 'The town'} auctioned ${holding.title} because property tax was not paid for a year`,
        at
      );
    const clerk = clerkOf(holding.listing);
    void letter(clerk.id, {
      subject: `Unpaid property tax: ${holding.title}`,
      facts: `${usd(due)} for ${fullAddress(holding.listing)} are unpaid. ${paid.message} After twelve months the town may sell the property to cover the debt.`,
      at,
      plain: true
    });
  }
  schedule('property.month', { holdingId }, { at: nextAt, key: `property:month:${holdingId}` });
});
export const clerkOf = (listing: Listing): Actor => {
  const hall = tryService('locality')?.townHall(listing.place) ?? {
    name: `City of ${listing.place.city}`,
    domain: 'city.example'
  };
  return person(`clerk:${listing.place.city}`, {
    job: `Head of building permits at ${hall.name}`,
    place: listing.place,
    domain: hall.domain,
    bio: 'Applies the building code, listens to residents, does not like surprises. Reports to an elected council.'
  });
};

export function payOwed(holdingId: Id, source: PaySource): Result {
  const holding = holdingById(holdingId);
  if (!holding?.owedCents) return no('Nothing is owed.');
  const paid = pay({
    source,
    amountCents: holding.owedCents,
    merchant: 'Property tax and fees',
    memo: holding.title,
    category: 'taxes'
  });
  if (paid.ok) editHolding(holdingId, (h) => void (h.owedCents = 0));
  return paid;
}

/** The building is gone, and the hall in it. */
export function loseIt(holdingId: Id, why: string, at: Ms): void {
  const holding = holdingById(holdingId);
  if (!holding || !live(holding)) return;
  if (holding.siteId) tryService('halls')?.close(holding.siteId);
  for (const key of ['month', 'buyer', 'tenant', 'cooler', 'town'])
    cancelTask(`property:${key}:${holdingId}`);
  const project = holding.projectId ? projectById(holding.projectId) : undefined;
  property.set((s) => {
    const h = s.holdings[holdingId];
    h.endedAt = at;
    delete h.sale;
    if (project && s.projects[project.id].stage !== 'done') s.projects[project.id].stage = 'stopped';
    for (const t of h.tenants) t.status = 'ended';
  });
  for (const { agreementId } of holding.tenants) endAgreement(agreementId, 'terminated', why, at);
  record({ text: `${why}.`, public: true, weight: 0.7, at });
}

export function leave(holdingId: Id): Result {
  const holding = holdingById(holdingId);
  const agreement = holding?.agreementId ? getAgreement(holding.agreementId) : undefined;
  if (holding?.tenure !== 'leased' || !agreement)
    return no('Only a lease can be ended. Sell the building instead.');
  return giveNotice(agreement.id, 'player') ? ok : no('Notice has already been given.');
}

/** Contracts of a building that already belongs to the player: rent, mortgage, tenants. */
export function holdingContractChanged(agreementId: Id, event: string, at: Ms): void {
  for (const holding of holdings()) {
    if (
      holding.agreementId === agreementId &&
      holding.tenure === 'leased' &&
      ['terminated', 'breached', 'completed'].includes(event)
    )
      loseIt(
        holding.id,
        `The lease of ${fullAddress(holding.listing)} ended${event === 'breached' ? ' because the rent was not paid' : ''}`,
        at
      );
    if (holding.loan?.agreementId === agreementId) {
      if (event === 'met')
        editHolding(holding.id, (h) => {
          if (!h.loan) return;
          const { owedCents = 0, aprPct = 7, monthlyCents = 0 } = h.loan;
          h.loan.owedCents = Math.max(0, Math.round(owedCents * (1 + aprPct / 1200) - monthlyCents));
        });
      if (event === 'completed') editHolding(holding.id, (h) => void (h.loan && (h.loan.status = 'repaid')));
      if (event === 'breached') {
        editHolding(holding.id, (h) => void (h.loan && (h.loan.status = 'called')));
        loseIt(
          holding.id,
          `${holding.loan.lender} foreclosed on ${fullAddress(holding.listing)} after missed instalments`,
          at
        );
      }
    }
    const tenant = holding.tenants.find((t) => t.agreementId === agreementId);
    if (tenant) {
      const status =
        event === 'signed'
          ? 'running'
          : ['declined', 'expired', 'withdrawn', 'terminated', 'breached', 'completed'].includes(event)
            ? 'ended'
            : undefined;
      if (!status) continue;
      editHolding(holding.id, (h) => {
        const target = h.tenants.find((t) => t.id === tenant.id);
        if (target) target.status = status;
      });
      seatTenants(holding.id);
    }
  }
}
function seatTenants(holdingId: Id): void {
  const holding = holdingById(holdingId);
  if (!holding?.siteId) return;
  tryService('halls')?.adjust(holding.siteId, (site) => {
    if (site.plant)
      site.plant.tenants = holding.tenants
        .filter(({ status }) => status === 'running')
        .map(({ id, name, racks, kw }) => ({ id, name, racks, kw }));
  });
}

/* -------------------------------------------------------- selling ------------------------------------------------- */

/** What somebody pays for it now, local money: the building, and part of what was built into it. */
export function worthOf(holding: Holding): number {
  const { listing, projectId } = holding;
  const { saleM2 } = levelAt(listing.place);
  const project = projectId ? projectById(projectId) : undefined;
  const faults =
    listing.secret.faults
      .filter(({ id }) => !holding.repaired?.includes(id))
      .reduce((sum, { costUsd }) => sum + costUsd * 100, 0) * 0.4;
  const base = holding.paidCents || Math.round(saleM2 * (listing.floorM2 || listing.lotM2 * 0.3) * 100);
  return Math.max(
    0,
    local(
      base - faults + (project?.stage === 'done' ? project.design.totalUsd * 100 * 0.62 : 0),
      listing.currency
    )
  );
}
export function sell(holdingId: Id, ask: number): Result {
  const holding = holdingById(holdingId);
  if (!holding || !live(holding)) return no('Not found.');
  if (holding.tenure !== 'owned') return no('You rent this building, you cannot sell it.');
  if (!(ask > 0)) {
    editHolding(holdingId, (h) => void delete h.sale);
    cancelTask(`property:buyer:${holdingId}`);
    return ok;
  }
  const at = clock.now();
  editHolding(
    holdingId,
    (h) => void (h.sale = { ask, since: h.sale?.since ?? at, offers: h.sale?.offers ?? [] })
  );
  planBuyer(holdingId, at);
  return ok;
}
function planBuyer(holdingId: Id, at: Ms): void {
  const holding = holdingById(holdingId);
  if (!holding?.sale) return;
  const steep = holding.sale.ask / Math.max(1, worthOf(holding));
  if (steep > 2.2) return;
  // At a fair price somebody comes about every two weeks; at half as much again only every other month.
  const days = -Math.log(1 - rng(`${holdingId}:${at}`).next()) * 14 * Math.max(0.75, steep) ** 4;
  schedule(
    'property.buyer',
    { holdingId },
    { at: at + clamp(days, 1, 160) * DAY, key: `property:buyer:${holdingId}` }
  );
}
const BUYER = `You decide who asks about an industrial building that stands for sale in one town, and what they would pay. You know the market there: hauliers, family offices, developers, a business that grows out of its yard, speculators, now and then a fool with money. Think of the one who would really turn up for this building at this price this month, and see it with their eyes: what they need it for, what puts them off, what they know from asking around. Many buyers offer far below, some insult the seller, a few pay well because the place fits them. Somebody of their own kind, not the same sort of buyer as those who asked before.
- job: who they are, their trade or business, concretely, at most 12 words. No real company and no real person.
- wants: one or two sentences: what for, and what they hold against the building.
- pays: what the building is worth to them, as a share of the estimate in percent.`;

onTask('property.buyer', async ({ holdingId }, { at }) => {
  const holding = holdingById(holdingId);
  if (!holding?.sale || !live(holding)) return;
  // Nobody waits longer than a month for an answer, and where four are bidding a fifth stays away.
  editHolding(holdingId, (h) => {
    for (const offer of h.sale?.offers ?? [])
      if (offer.status === 'open' && at - offer.at > 30 * DAY) offer.status = 'withdrawn';
  });
  const others = holdingById(holdingId)?.sale?.offers.filter(({ status }) => status === 'open') ?? [];
  if (others.length > 3) return planBuyer(holdingId, at);
  if (!brainAvailable('react')) return { retryIn: 6 * HOUR };
  const { currency } = holding.listing;
  const worth = worthOf(holding);
  const before = (holding.sale.offers ?? [])
    .slice(-5)
    .map(
      ({ actorId, amountCents }) =>
        `${getActor(actorId)?.occupation ?? ''}: ${cash(local(amountCents, currency), currency)}`
    );
  const lead = await brain
    .json({
      task: 'property.buyer',
      lane: 'react',
      system: BUYER,
      prompt: `Building: ${factsOf(holding.listing).replace(/, [^,]*$/, '')}\nAsked: ${cash(holding.sale.ask, currency)}, for ${Math.round((at - holding.sale.since) / DAY)} days\nEstimate of an appraiser: ${cash(worth, currency)}\nWhat an inspection finds: ${
        holding.listing.secret.faults
          .filter(({ id }) => !holding.repaired?.includes(id))
          .map(({ text }) => text)
          .join('; ') || 'nothing'
      }\nInside: ${holding.siteId ? 'a data hall in operation' : 'empty'}\nThe seller: ${currentCompany()?.name ?? playerName()}\nAsked before: ${before.join('; ') || 'nobody'}`,
      schema: z.object({ job: z.string(), wants: z.string(), pays: z.number() }),
      maxTokens: 300
    })
    .catch(() => undefined);
  if (!lead) return { retryIn: 6 * HOUR };
  const r = rng(`buyer:${holdingId}:${at}`);
  const buyer = person(`buyer:${holdingId}:${hash(String(at)) % 97}`, {
    job: lead.job.trim().slice(0, 120),
    place: holding.listing.place,
    domain: 'property-buyers.example',
    bio: lead.wants.trim().slice(0, 300)
  });
  // What it is worth to them. Of a bargain they give away only a part.
  const limit = worth * clamp(lead.pays / 100, 0.3, 1.12);
  const { ask } = holding.sale;
  const amount = Math.round((limit > ask ? ask + (limit - ask) * r.float(0, 0.45) : limit) / 1000) * 1000;
  editHolding(
    holdingId,
    (h) =>
      void h.sale?.offers.push({
        id: newId('bid'),
        actorId: buyer.id,
        name: buyer.name,
        amountCents: cents(amount, currency),
        at,
        status: 'open'
      })
  );
  planBuyer(holdingId, at);
  await letter(buyer.id, {
    subject: `Offer for ${holding.listing.address}`,
    facts: `${buyer.name} offers ${cash(amount, currency)} for ${fullAddress(holding.listing)}, asked are ${cash(holding.sale.ask, currency)}. Cash at closing in 30 days. What they want it for and hold against it: ${lead.wants.trim()} ${playerName()} accepts or refuses it on the property's page.`,
    at
  });
});
export function buyerPowers(actor: Actor): Power[] {
  for (const holding of holdings()) {
    const bid = holding.sale?.offers.find((o) => o.actorId === actor.id && o.status === 'open');
    if (!holding.sale || !bid) continue;
    const { currency } = holding.listing;
    const most = Math.min(holding.sale.ask, worthOf(holding) * 1.08);
    return [
      {
        id: 'raise_bid',
        what: `raise your offer for ${fullAddress(holding.listing)} from ${cash(local(bid.amountCents, currency), currency)}. amount: the new figure in ${currency}; your own limit, which you keep to yourself, is ${cash(most, currency)}.`,
        weight: 0.35,
        when: 'talk',
        allow: ({ amount = 0 }) => (amount <= most ? true : 'more than it is worth to you'),
        run: ({ amount = 0 }) => {
          editHolding(holding.id, (h) => {
            const target = h.sale?.offers.find(({ id }) => id === bid.id);
            if (target) target.amountCents = Math.max(target.amountCents, cents(amount, currency));
          });
          return `${actor.name} now offers ${cash(amount, currency)} for ${fullAddress(holding.listing)}.`;
        }
      }
    ];
  }
  return [];
}
export function acceptBuyer(holdingId: Id, offerId: Id, accept: boolean): Result {
  const holding = holdingById(holdingId);
  const bid = holding?.sale?.offers.find(({ id }) => id === offerId);
  if (!holding || !bid || bid.status !== 'open') return no('This offer is no longer open.');
  if (accept && holding.sale?.offers.some(({ status }) => status === 'agreed'))
    return no('You have already agreed with somebody else.');
  editHolding(holdingId, (h) => {
    const target = h.sale?.offers.find(({ id }) => id === offerId);
    if (target) target.status = accept ? 'agreed' : 'refused';
  });
  if (accept) {
    cancelTask(`property:buyer:${holdingId}`);
    schedule('property.sold', { holdingId, offerId }, { at: clock.now() + 30 * DAY });
  }
  return ok;
}
onTask('property.sold', ({ holdingId, offerId }, { at }) => {
  const holding = holdingById(holdingId);
  const bid = holding?.sale?.offers.find(({ id }) => id === offerId);
  if (!holding || !bid || !live(holding)) return;
  const fee = Math.round(bid.amountCents * 0.04);
  const debt = holding.loan?.status === 'running' ? (holding.loan.owedCents ?? 0) : 0;
  const account = receivingAccount({ companyId: currentCompany()?.id });
  const left = bid.amountCents - fee - debt;
  if (account && left > 0)
    credit({
      accountId: account.id,
      amountCents: left,
      merchant: bid.name,
      memo: `Sale of ${holding.title}, less ${usd(fee)} commission${debt ? ` and ${usd(debt)} to ${holding.loan?.lender}` : ''}`,
      category: 'investment',
      at
    });
  if (holding.loan?.agreementId)
    endAgreement(holding.loan.agreementId, 'completed', 'Repaid from the sale', at);
  loseIt(
    holdingId,
    `${playerName()} sold ${fullAddress(holding.listing)} to ${bid.name} for ${usd(bid.amountCents)}`,
    at
  );
});

/* -------------------------------------------------------- tenants ------------------------------------------------- */

export function planTenant(holdingId: Id, at: Ms): void {
  schedule(
    'property.tenant',
    { holdingId },
    { at: at + rng(`tenant:${holdingId}:${at}`).float(12, 55) * DAY, key: `property:tenant:${holdingId}` }
  );
}
const TENANT = `You decide who asks for racks in a small data hall that has space left. You know who has servers and no hall in such a place: a hoster, a clinic, a render house, a telecoms company, a university, somebody who mines coins, a start-up with more ambition than money. Think of the one who would really ask here this month, given the country, the hall, its price band and its record. When nobody would come to this hall, say so.
- nobody: true when no one comes this time.
- name: their company, invented. job: the contact's job there. bio: one sentence on what they are like to deal with and what worries them.
- racks and kw: what they need, within what is free.
- perKw: dollars a kilowatt and month they offer at first, electricity included. They try to pay less than they could.
- message: their first message to the operator in their own words, two to four sentences, with the racks, the kilowatts and the monthly price they offer.`;

onTask('property.tenant', async ({ holdingId }, { at }) => {
  const holding = holdingById(holdingId);
  const datacenter = tryService('datacenter');
  const site = holding?.siteId ? datacenter?.site(holding.siteId) : undefined;
  if (!holding || !live(holding) || !site || site.status !== 'active') return;
  planTenant(holdingId, at);
  if (holding.tenants.some(({ status }) => status === 'offered')) return;
  const taken = holding.tenants
    .filter(({ status }) => status === 'running')
    .reduce((sum, t) => sum + t.kw, 0);
  const nodes = datacenter?.nodes(site.id) ?? [];
  const drawn = nodes.reduce((sum, { watts }) => sum + watts / 1000, 0);
  const used = new Set(nodes.map(({ rack }) => rack)).size;
  const running = holding.tenants.filter(({ status }) => status === 'running');
  const freeRacks = site.racks - used - running.reduce((sum, t) => sum + t.racks, 0);
  const freeKw = Math.floor(site.powerKw - taken - drawn);
  if (freeRacks < 1 || freeKw < 4) return;
  if (!brainAvailable('react')) return;
  // Wholesale colocation in 2026 goes for about $190 a kilowatt and month; unknown halls get less.
  const level = clamp((tryService('locality')?.rentLevel(holding.listing.place) ?? 1500) / 1900, 0.7, 1.35);
  const usual = Math.round(
    175 * level * (site.redundancy === '2N' ? 1.15 : site.redundancy === 'N' ? 0.8 : 1)
  );
  const { city, country } = holding.listing.place;
  const outages = (tryService('halls')?.events(site.id) ?? []).filter((event) => at - event.at < 60 * DAY);
  const lead = await brain
    .json({
      task: 'property.tenant',
      lane: 'react',
      system: TENANT,
      prompt: `Hall: ${site.name}, ${city}, ${country}, run by ${currentCompany()?.name ?? playerName()}\nFree: ${freeRacks} racks of up to ${site.rackKw} kW, ${freeKw} kW in all\nRedundancy: ${site.redundancy}; ${site.upsMinutes} minutes of batteries, ${site.generatorHours} hours of diesel; ${site.fibreCarriers} fibre carriers\nUsual price there: about $${usual} a kilowatt and month\nThe last 60 days: ${
        outages.length
          ? outages
              .slice(-4)
              .map(({ text }) => text)
              .join('; ')
          : 'no trouble'
      }\nTenants so far: ${
        holding.tenants
          .slice(-5)
          .map(({ name, status }) => `${name} (${status})`)
          .join('; ') || 'none'
      }`,
      schema: z.object({
        nobody: z.boolean(),
        name: z.string(),
        job: z.string(),
        bio: z.string(),
        racks: z.number(),
        kw: z.number(),
        perKw: z.number(),
        message: z.string()
      }),
      maxTokens: 500
    })
    .catch(() => undefined);
  const racks = clamp(Math.round(lead?.racks ?? 0), 0, freeRacks);
  const kw = clamp(Math.round(lead?.kw ?? 0), 0, Math.min(freeKw, Math.floor(racks * site.rackKw)));
  if (!lead || lead.nobody || racks < 1 || kw < 1 || !lead.name.trim()) return;
  const monthlyCents = Math.round((kw * 100 * clamp(lead.perKw, usual * 0.35, usual * 1.6)) / 1000) * 1000;
  const company = lead.name.trim().slice(0, 60);
  const contact = person(`tenant:${holdingId}:${at}`, {
    job: `${lead.job.trim().slice(0, 80)}, ${company}`,
    place: holding.listing.place,
    domain: `${slug(company) || 'tenant'}.example`,
    bio: lead.bio.trim().slice(0, 300)
  });
  const agreement = offerAgreement({
    kind: 'lease',
    title: `Colocation: ${racks} ${racks === 1 ? 'rack' : 'racks'} in ${site.name}`,
    counterpartyId: contact.id,
    counterpartyName: contact.name,
    counterpartyEmail: contact.handles.email,
    companyId: currentCompany()?.id,
    message: lead.message.trim(),
    text: `# Colocation agreement\n\n**Customer:** ${company}, represented by ${contact.name}\n**Hall:** ${site.name}, ${fullAddress(holding.listing)}\n\n${racks} racks with ${kw} kW for ${usd(monthlyCents)} a month, electricity and cooling included, 12 months.\n\nThe operator keeps power and temperature. If the racks are without power for more than 24 hours in a month, the customer may leave at once.`,
    obligations: [
      {
        by: 'counterparty',
        text: 'Pay the monthly fee',
        dueInMs: DAY,
        everyMs: MONTH,
        times: 12,
        check: { kind: 'payment', amountCents: monthlyCents }
      }
    ],
    noticeMs: 60 * DAY,
    termMs: 360 * DAY,
    expiresAt: at + 9 * DAY,
    owner: 'property',
    ref: holdingId,
    at
  });
  editHolding(
    holdingId,
    (h) =>
      void h.tenants.push({
        id: newId('tenant'),
        actorId: contact.id,
        name: company,
        racks,
        kw,
        monthlyCents,
        agreementId: agreement.id,
        status: 'offered'
      })
  );
});

/* ------------------------------------------------------- machines ------------------------------------------------- */

/** One unit in ten fails in a year; a technician needs a day or two. */
export function planCooler(holdingId: Id, units: number, at: Ms): void {
  const wait = -Math.log(1 - rng(`cooler:${holdingId}:${at}`).next()) * (3650 / Math.max(1, units));
  schedule(
    'property.cooler',
    { holdingId },
    { at: at + clamp(wait, 5, 1500) * DAY, key: `property:cooler:${holdingId}` }
  );
}
onTask('property.cooler', ({ holdingId, repaired }, { at }) => {
  const holding = holdingById(holdingId);
  const halls = tryService('halls');
  const project = holding?.projectId ? projectById(holding.projectId) : undefined;
  if (!holding?.siteId || !live(holding) || !halls || !project) return;
  const site = tryService('datacenter')?.site(holding.siteId);
  const all = project.design.coolers.units;
  if (!site?.plant) return;
  halls.adjust(holding.siteId, (s) => {
    if (s.plant) s.plant.cooling.units = repaired ? all : Math.max(0, s.plant.cooling.units - 1);
  });
  if (repaired) return planCooler(holdingId, all, at);
  const hours = rng(`repair:${holdingId}:${at}`).float(9, 60);
  schedule(
    'property.cooler',
    { holdingId, repaired: true },
    { at: at + hours * HOUR, key: `property:cooler:${holdingId}` }
  );
  record({
    text: `A cooling unit failed at ${site.name}; the technician expects ${Math.round(hours)} hours.`,
    public: false,
    weight: 0.25,
    at
  });
  void letter(contractorOf(holding).id, {
    subject: `${site.name}: cooling unit down`,
    facts: `One of ${all} cooling units at ${site.name} stopped. Repair takes about ${Math.round(hours)} hours. ${project.plan.redundancy === 'N' ? 'There is no spare unit: the hall will get warm under full load.' : 'The spare unit has taken over.'}`,
    at,
    plain: true
  });
});
const contractorOf = (holding: Holding): Actor =>
  person(`service:${holding.id}`, {
    job: 'Service manager for cooling and power',
    place: holding.listing.place,
    domain: `${slug(holding.listing.place.city)}-hall-service.example`,
    bio: 'Keeps halls running, tells it as it is.'
  });
