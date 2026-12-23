import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { oneLine } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, hash } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getActor, noteAbout, rememberActor } from '@/world/actors';
import {
  getAgreement,
  meetObligation,
  offerAgreement,
  receivingAccount,
  withdrawAgreement
} from '@/world/agreements';
import { worldBrief } from '@/world/brief';
import { holdings, setHolding } from '@/world/holdings';
import { publishHeadline } from '@/world/headlines';
import { record } from '@/world/journal';
import { credit, usd } from '@/world/money';
import { orgActor, ORGS } from '@/world/orgs';
import { playerName } from '@/world/player';
import { activeSeat, getSeat } from '@/world/seats';
import { affect, book, cashOf, changeHeads, levelsNow, numbersLine, setPlatform } from './books';
import { rebase } from './business';
import { mailName } from './opening';
import { insideOf, later, mindOf } from './talk';
import { mailFrom, tell } from './tell';
import {
  activePeople,
  boss,
  edit,
  getFirm,
  holdingFor,
  hq,
  logged,
  ownerName,
  ownersPart,
  parentFor,
  runs,
  staff,
  talks
} from './state';
import type { Actor } from '@/contracts/actors';
import type { Agreement } from '@/contracts/agreements';
import type { Holding } from '@/contracts/holdings';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Power } from '@/world/powers';
import type { Bid, Firm } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Word got around that the company is for sale. */
    'hq.buyers': { firmId: Id };
    /** Regulators and lawyers are done: money against shares. */
    'hq.closing': { firmId: Id; bidId: Id };
    /** The last day of a company that is being wound up. */
    'hq.lights': { firmId: Id };
  }
}

/** The world hears about it to the extent the company matters. */
const importanceOf = (cents: Cents): number =>
  clamp(Math.log10(Math.max(1, cents / 1e8)) / 5 + 0.05, 0.02, 0.9);

/** Decides nothing any more: the console closes behind the player. Their people and books stay as they were. */
export function endFirm(firmId: Id, why: string, at: Ms = clock.now()): void {
  const firm = getFirm(firmId);
  if (!firm || firm.endedAt) return;
  edit(firmId, (f) => {
    f.endedAt = at;
    f.endReason = why;
    delete f.signedInUntil;
    delete f.forSaleSince;
    delete f.windDownAt;
    for (const bid of f.bids) if (bid.status === 'open') bid.status = 'expired';
    for (const post of f.posts)
      if (post.status === 'draft' || post.status === 'scheduled') post.status = 'dropped';
  });
  cancelTask(`hq.lights:${firmId}`);
  // The account the player opened for it stays theirs, but speaks for nobody any more.
  if (firm.kind === 'own') tryService('social')?.companyAccount(mindOf(firm), null);
  for (const bid of firm.bids)
    if (bid.agreementId && getAgreement(bid.agreementId)?.status === 'offered')
      withdrawAgreement(bid.agreementId, why, at);
  talks.set((s) => {
    for (const t of Object.values(s.byId))
      if (t.firmId === firmId && t.order && ['talking', 'proposed', 'running'].includes(t.order.stage))
        t.order.stage = 'dropped';
  });
}

/* --------------------------------------------------------- selling ------------------------------------------------ */

export function putUpForSale(firmId: Id): void {
  const firm = getFirm(firmId);
  // Whoever only runs it cannot sell or close it: that is for its owners.
  if (!firm || firm.kind !== 'held' || firm.forSaleSince || !runs(firmId) || activeSeat(firmId)) return;
  const now = clock.now();
  edit(firmId, (f) => void (f.forSaleSince = now));
  logged(firmId, playerName(), 'Asked for buyers');
  schedule(
    'hq.buyers',
    { firmId },
    { in: (2 + (hash(`${firmId}${now}`) % 40) / 10) * DAY, key: `hq.buyers:${firmId}` }
  );
}
export function stopSale(firmId: Id): void {
  if (!runs(firmId)) return;
  edit(firmId, (f) => {
    delete f.forSaleSince;
    for (const bid of f.bids) if (bid.status === 'open') bid.status = 'refused';
  });
  cancelTask(`hq.buyers:${firmId}`);
  logged(firmId, playerName(), 'Took the company off the market');
}

const BUYERS = `The owner of a company quietly looks for a buyer. You are the banker who asked around, and report who is seriously interested and what they would pay for the whole company in cash, in this world, right now.
Buyers know the trade: they pay for revenue, growth, people and name, and pay less for losses, debt of trust and trouble. Small companies change hands for one to four times a year's revenue, healthy fast ones for more, a famous one for what somebody needs it for. When nobody would really want it, the list is empty.
A buyer from the list of organisations is given by its id. Otherwise invent one that would exist: a competitor, a fund, a former partner, a rich private person. Never name a real private person or a real company that is not on the list.
words: what they write to the owner, in two or three sentences: what they like, what they do not, what they would do with it. They pay once, at closing. Some would close half of it, and say so or hide it.
leak: whether word of it got around among the staff.`;

/** What it is worth on paper: the market module's estimate, or a rough multiple of what it earns. */
export async function worthOf(firm: Firm): Promise<Cents> {
  const asked = await tryService('market')
    ?.valuation(firm.id)
    .catch(() => null);
  const levels = levelsNow(firm);
  const year = (levels?.revenue ?? 0) * 12;
  const own = Math.max(
    year * 1.5 + Math.max(0, (levels?.profit ?? 0) * 12) * 6,
    cashOf(firm) ?? 0,
    1_000_000
  );
  // Nobody values a company below a fraction of what it has and earns; such an answer is a slip.
  return Math.round(Math.max(asked?.cents ?? own, own / 4));
}

async function findBuyers(firm: Firm, at: Ms): Promise<void> {
  const worth = await worthOf(firm);
  const actor = getActor(firm.id);
  const orgs = ORGS.filter(
    ({ domain, sector }) => domain !== firm.domain && !['government', 'regulator', 'media'].includes(sector)
  ).slice(0, 80);
  const { buyers, banker, leak } = await brain.json({
    task: 'hq.buyers',
    lane: 'react',
    system: BUYERS,
    prompt: [
      worldBrief({ news: 4 }),
      `<company>\n${insideOf(firm)}\nOthers would value all of it at about ${usd(worth, { compact: true })}.\n</company>`,
      `<organisations>\n${orgs.map((o, i) => `o${i + 1}: ${o.name}`).join(', ')}\n</organisations>`
    ].join('\n'),
    schema: z.object({
      buyers: z
        .array(
          z.object({
            id: z.enum(['invented', ...orgs.map((_, i) => `o${i + 1}`)] as [string, ...string[]]),
            name: z.string(),
            who: z.string().describe('under 12 words'),
            offerUsd: z
              .number()
              .describe(
                'what they pay for all of the company on the day it changes hands, nothing that comes later'
              ),
            words: z.string()
          })
        )
        .describe('0 to 3'),
      banker: z.string().describe('one or two sentences to the owner about how the search went'),
      leak: z.boolean()
    })
  });
  const bids = buyers.slice(0, 3).flatMap((b): Bid[] => {
    if (!(b.offerUsd > 0) || !b.name.trim()) return [];
    const org = orgs[Number(b.id.slice(1)) - 1];
    const buyer = org ? orgActor(org) : undefined;
    // An offer far from any sense is a slip of the pen.
    const cents = Math.round(clamp(b.offerUsd * 100, worth * 0.05, worth * 3));
    const id = newId('bid');
    const offered = `I offered ${usd(cents)} for all of ${firm.name}, a company of ${ownerName(firm)}, paid at closing. I wrote: "${oneLine(b.words)}"`;
    if (buyer) noteAbout(buyer.id, offered);
    else
      rememberActor({
        id: `buyer:${id}`,
        kind: 'org',
        name: b.name.trim(),
        real: false,
        simulatable: true,
        handles: { email: `${mailName(b.name.split(',')[0])}@gmail.com` },
        bio: b.who,
        interests: [firm.about.sector],
        voice: 'businesslike, brief',
        traits: {
          warmth: 0.4,
          skepticism: 0.7,
          humor: 0.2,
          generosity: 0.3,
          techSavvy: 0.6,
          temper: 0.3,
          activity: 0.5
        },
        reach: 2000,
        relation: { sentiment: 5, familiarity: 5, notes: [{ at, text: offered }] }
      });
    return [
      {
        id,
        actorId: buyer?.id ?? `buyer:${id}`,
        name: buyer?.name ?? b.name.trim(),
        cents,
        words: b.words.trim(),
        at,
        until: at + 12 * DAY,
        status: 'open'
      }
    ];
  });
  edit(firm.id, (f) => void f.bids.unshift(...bids));
  mailFrom(
    firm,
    { name: `${firm.name} Corporate Development`, box: 'corpdev' },
    {
      subject: bids.length
        ? `${bids.length} offer${bids.length > 1 ? 's' : ''} for ${firm.name}`
        : `No buyer for ${firm.name} yet`,
      text: `${banker.trim()}${bids.map((b) => `\n\n${b.name}: ${usd(b.cents)}`).join('')}`,
      path: '/ownership',
      at
    }
  );
  tell(firm, {
    title: bids.length ? `${bids.length} offers for ${firm.name}` : 'No offers yet',
    body: banker,
    path: '/ownership',
    at
  });
  if (leak) {
    affect(firm.id, { on: 'mood', by: -0.08, rampDays: 2, fadeDays: 40, why: 'Rumours of a sale', at });
    tryService('agency')?.stir({
      actorIds: activePeople(firm)
        .slice(0, 3)
        .map(({ id }) => id),
      about: `Word got around at ${firm.name} that ${playerName()} wants to sell the company.`,
      within: 3 * DAY
    });
  }
  // Still for sale without an offer: somebody else may turn up later.
  if (!bids.length)
    schedule('hq.buyers', { firmId: firm.id }, { at: at + 14 * DAY, key: `hq.buyers:${firm.id}` });
  else if (actor)
    record({
      text: `${bids.map((b) => `${b.name} offered ${usd(b.cents, { compact: true })}`).join(', ')} for ${firm.name}.`,
      who: [firm.id, ...bids.flatMap((b) => b.actorId ?? [])],
      weight: 0.35,
      mine: true,
      at
    });
}

/** The buyer thought about it, or was talked into something else. Zero takes the offer back. */
function changeBid(firm: Firm, bid: Bid, cents: Cents, at: Ms): string {
  const contract = bid.agreementId ? getAgreement(bid.agreementId) : undefined;
  if (contract?.status === 'offered') withdrawAgreement(contract.id, `${bid.name} changed the offer`, at);
  edit(firm.id, (f) => {
    const b = f.bids.find(({ id }) => id === bid.id);
    if (!b) return;
    delete b.agreementId;
    if (cents > 0) Object.assign(b, { cents, status: 'open', until: at + 10 * DAY });
    else b.status = 'expired';
  });
  const text =
    cents > 0
      ? `${bid.name} now offers ${usd(cents)} for ${firm.name}, before it was ${usd(bid.cents)}.`
      : `${bid.name} took back the offer for ${firm.name}.`;
  tell(firm, {
    title: cents > 0 ? `${usd(cents)} for ${firm.name}` : `${bid.name} is out`,
    body: text,
    path: '/ownership',
    at
  });
  return text;
}

/** What somebody with an open offer for a company of the player can do while they talk about it. */
export function bidderPowers(actor: Actor): Power[] {
  return Object.values(hq.get().firms).flatMap((firm): Power[] => {
    const bid = firm.bids.find((b) => b.actorId === actor.id && b.status === 'open');
    if (!bid || !runs(firm.id) || bid.until < clock.now()) return [];
    return [
      {
        id: 'change_offer',
        when: 'talk',
        what: `change your offer for ${firm.name}, now ${usd(bid.cents)}. amount: the new price in dollars, paid once at closing. Only this counts, not what is said in a message`,
        weight: 0.35,
        allow: ({ amount }) =>
          amount && amount > 0 && Math.round(amount * 100) !== bid.cents ? true : 'needs a new price',
        run: ({ amount = 0 }, moment) =>
          changeBid(firm, bid, Math.round(amount * 100), moment?.at ?? clock.now())
      },
      {
        id: 'withdraw_offer',
        what: `take back your offer of ${usd(bid.cents)} for ${firm.name}, for good`,
        weight: 0.35,
        run: (_, moment) => changeBid(firm, bid, 0, moment?.at ?? clock.now())
      }
    ];
  });
}

/** Takes an offer: the contract goes to DocuSign, and only a signature binds. */
export function acceptBid(firmId: Id, bidId: Id): Agreement | null {
  const firm = getFirm(firmId);
  const bid = firm?.bids.find(({ id }) => id === bidId);
  if (!firm || !bid || bid.status !== 'open' || !runs(firmId) || bid.until < clock.now()) return null;
  if (bid.agreementId && getAgreement(bid.agreementId)?.status === 'offered')
    return getAgreement(bid.agreementId) ?? null;
  const part = ownersPart(firm);
  const parent = parentFor(firm);
  const cents = Math.round(bid.cents * part);
  // Without a part of it there is nothing to sell.
  if (cents <= 0) return null;
  const agreement = offerAgreement({
    kind: 'acquisition',
    title: `Purchase of ${firm.name}`,
    counterpartyId: bid.actorId ?? firmId,
    counterpartyName: bid.name,
    owner: 'hq',
    ref: `${firmId}|${bidId}`,
    companyId: parent?.companyId,
    valueCents: cents,
    expiresAt: bid.until,
    text: [
      `# Purchase agreement`,
      `between **${ownerName(firm)}** (the Seller)${parent ? `, represented by ${playerName()},` : ''} and **${bid.name}** (the Buyer).`,
      `## 1. What is sold\nThe Seller sells all of their shares in ${firm.name}${firm.domain ? ` (${firm.domain})` : ''}, ${(part * 100).toFixed(part === 1 ? 0 : 1)}% of the company, with everything that belongs to them.`,
      `## 2. Price\n${usd(cents)} in cash, paid at closing ${parent ? `into the books of ${parent.name}` : "to the Seller's bank account"}. The price for the whole company is ${usd(bid.cents)}.`,
      `## 3. Closing\nClosing takes place about ten days after signature. Until then the Seller runs the company as usual and takes no money out of it.`,
      `## 4. After closing\nAll rights of the Seller in the company end, including access to its systems, accounts and premises.`
    ].join('\n\n'),
    obligations: [
      {
        by: 'counterparty',
        text: `Pay ${usd(cents)} at closing`,
        dueInMs: 14 * DAY,
        check: { kind: 'payment', amountCents: cents }
      }
    ]
  });
  edit(firmId, (f) => {
    const b = f.bids.find(({ id }) => id === bidId);
    if (b) b.agreementId = agreement.id;
  });
  return agreement;
}
export function refuseBid(firmId: Id, bidId: Id): void {
  const bid = getFirm(firmId)?.bids.find(({ id }) => id === bidId);
  if (!bid || bid.status !== 'open' || !runs(firmId)) return;
  edit(firmId, (f) => void (f.bids.find(({ id }) => id === bidId)!.status = 'refused'));
  if (bid.actorId) noteAbout(bid.actorId, `Our offer for ${getFirm(firmId)?.name} was refused.`, -2);
}

function onContract(agreement: Agreement, event: string): void {
  if (agreement.owner !== 'hq' || !agreement.ref) return;
  const [firmId, bidId] = agreement.ref.split('|');
  const at = clock.now();
  if (event === 'signed') {
    edit(firmId, (f) => {
      for (const b of f.bids)
        if (b.id === bidId) b.status = 'accepted';
        else if (b.status === 'open') b.status = 'refused';
    });
    logged(firmId, playerName(), `Sold to ${agreement.counterpartyName}, closing in about ten days`);
    schedule('hq.closing', { firmId, bidId }, { at: at + 10 * DAY, key: `hq.closing:${firmId}` });
  } else if (event === 'declined' || event === 'withdrawn' || event === 'expired')
    edit(firmId, (f) => {
      const b = f.bids.find(({ id }) => id === bidId);
      if (b && b.status === 'open') b.status = event === 'declined' ? 'refused' : 'expired';
    });
}

/** Money against shares, in one step: either both change hands or neither does. */
export function closeSale(firmId: Id, bidId: Id, at: Ms): boolean {
  const firm = getFirm(firmId);
  const bid = firm?.bids.find(({ id }) => id === bidId);
  const holding = firm && holdingFor(firm);
  const agreement = bid?.agreementId ? getAgreement(bid.agreementId) : undefined;
  const owner = holding?.parent;
  const account = receivingAccount({});
  if (!firm || !holding || bid?.status !== 'accepted' || !agreement || !(account || owner)) return false;
  const duty = agreement.obligations[0];
  const cents = duty.check?.kind === 'payment' ? duty.check.amountCents : 0;
  // What a company of the player owned, that company is paid for.
  if (owner)
    book(owner.companyId, { cents, what: `Sale of ${firm.name} to ${bid.name}`, kind: 'merger', at });
  else if (account)
    credit({
      accountId: account.id,
      amountCents: cents,
      merchant: bid.name,
      memo: `Sale of ${firm.name}`,
      category: 'investment',
      ref: `hq:${firmId}`,
      at
    });
  edit(firmId, (f) => void (f.bids.find(({ id }) => id === bidId)!.status = 'paid'));
  meetObligation(agreement.id, duty.id, `${usd(cents)} paid`, { at, amountCents: cents });
  mailFrom(
    firm,
    { name: `${firm.name} Corporate Development`, box: 'corpdev' },
    {
      subject: `Closed: ${firm.name} belongs to ${bid.name}`,
      text: `The sale closed today. ${usd(cents)} from ${bid.name} arrived in ${owner ? `the books of ${owner.name}` : account?.name}.\n\nYour access to the company's systems, its accounts and its rooms ended with it. The signed agreement stays with you in Docusign.`,
      at
    }
  );
  endFirm(firmId, `Sold to ${bid.name}`, at);
  setHolding({ ...holding, share: 0, control: false, parent: undefined });
  const seller = owner?.name ?? playerName();
  record({
    text: `${owner ? `${owner.name}, led by ${playerName()},` : playerName()} sold ${firm.name} to ${bid.name} for ${usd(cents)}.`,
    who: [firmId, ...(bid.actorId ? [bid.actorId] : []), ...activePeople(firm).map(({ id }) => id)],
    public: true,
    weight: 0.6,
    mine: true,
    at
  });
  publishHeadline({
    title: `${bid.name} buys ${firm.name} from ${seller}`,
    facts: `${bid.name} paid ${usd(bid.cents)} for ${firm.name}. ${firm.about.description} ${seller} no longer has a part in it.`,
    kind: 'other',
    about: 'player',
    actorId: firmId,
    importance: importanceOf(bid.cents),
    tags: ['takeover', 'market'],
    at
  });
  return true;
}

/* --------------------------------------------------- merging and splitting ----------------------------------------- */

/** One company the player owns outright goes into another. Books, people and accounts move over; nothing is lost. */
export function merge(fromId: Id, intoId: Id): { ok: true } | { ok: false; message: string } {
  const [from, into] = [getFirm(fromId), getFirm(intoId)];
  const [a, b] = [from && holdingFor(from), into && holdingFor(into)];
  if (!from?.business || !into?.business || !a || !b || fromId === intoId || !runs(fromId) || !runs(intoId))
    return { ok: false, message: 'Both companies have to be yours.' };
  if (activeSeat(fromId) || activeSeat(intoId))
    return { ok: false, message: 'You run one of them for its owners. A merger is theirs to decide.' };
  if (parentFor(from)?.companyId !== parentFor(into)?.companyId)
    return {
      ok: false,
      message: `${from.name} belongs to ${ownerName(from)} and ${into.name} to ${ownerName(into)}. One of them has to buy the other first.`
    };
  if (Math.abs(ownersPart(from) - ownersPart(into)) > 0.0001)
    return {
      ok: false,
      message: `${parentFor(from) ? `${ownerName(from)} owns` : 'You own'} ${(ownersPart(from) * 100).toFixed(1)}% of ${from.name} and ${(ownersPart(into) * 100).toFixed(1)}% of ${into.name}. The other shareholders would have to agree on an exchange of shares first.`
    };
  const now = clock.now();
  const joined = combine(from, into, now);
  edit(intoId, (f) => {
    Object.assign(f, joined);
    f.departments = mergeDepartments(f.departments, from.departments);
    f.about.products = [...f.about.products, ...from.about.products].slice(0, 12);
    if (!f.policy.length) f.policy = from.policy;
  });
  setPlatform(intoId, into.platform ?? from.platform);
  const top = boss(into);
  staff.set((s) => {
    for (const p of Object.values(s.byId))
      if (p.firmId === fromId && p.status === 'active')
        Object.assign(p, { firmId: intoId, managerId: p.managerId ?? top?.id });
  });
  endFirm(fromId, `Merged into ${into.name}`, now);
  affect(intoId, { on: 'mood', by: -0.07, rampDays: 10, fadeDays: 120, why: `The merger with ${from.name}` });
  affect(intoId, { on: 'costs', by: 0.04, rampDays: 20, fadeDays: 90, why: `Joining ${from.name}` });
  setHolding({ ...b, costCents: b.costCents + a.costCents });
  setHolding({ ...a, share: 0, control: false, parent: undefined });
  announce(
    into,
    `${from.name} becomes part of ${into.name}`,
    `${playerName()}, who ${parentFor(into) ? `runs both for ${ownerName(into)}` : 'owns both'}, merged ${from.name} into ${into.name}. ${Math.round(from.business.headcount)} people move over.`,
    fromId
  );
  return { ok: true };
}

const mergeDepartments = (a: Firm['departments'], b: Firm['departments']): Firm['departments'] => {
  const all = new Map(a.map((d) => [d.name, d.count]));
  for (const d of b) all.set(d.name, (all.get(d.name) ?? 0) + d.count);
  return [...all].map(([name, count]) => ({ name, count }));
};

/** Two sets of books as one, opened now. Money is added to the cent. */
export function combine(a: Firm, b: Firm, now: Ms): Pick<Firm, 'business' | 'effects' | 'ledger'> {
  const [x, y] = [a, b].map((f) => ({
    ...rebase(f.business!, f.effects, f.ledger, now),
    levels: levelsNow(f, now)!,
    cash: cashOf(f, now) ?? 0
  }));
  const revenue = x.levels.revenue + y.levels.revenue;
  const mix = (of: (one: typeof x) => number, by: (one: typeof x) => number): number => {
    const total = by(x) + by(y);
    return total ? (of(x) * by(x) + of(y) * by(y)) / total : (of(x) + of(y)) / 2;
  };
  const income = (one: typeof x): number => one.levels.revenue;
  const heads = (one: typeof x): number => one.levels.headcount;
  return {
    business: {
      at: now,
      revenueCents: revenue,
      customers: x.levels.customers + y.levels.customers,
      growth: mix((one) => one.business.growth, income),
      growthFrom: Math.max(x.business.growthFrom, y.business.growthFrom),
      headcount: x.levels.headcount + y.levels.headcount,
      payrollCents: x.levels.payroll + y.levels.payroll,
      variable: revenue ? (x.levels.variable + y.levels.variable) / revenue : 0,
      fixedCents: x.levels.other + y.levels.other,
      cashCents: x.cash + y.cash,
      reputation: mix((one) => one.levels.reputation, income),
      mood: mix((one) => one.levels.mood, heads),
      ...((x.business.flat || y.business.flat) && { flat: true })
    },
    effects: [],
    // The history of the one that stays.
    ledger: b.ledger
  };
}

const SPIN = `The owner takes a part of a company and makes it a company of its own. You say, from what was asked and what the company is, what exactly leaves and how much of it: revenue, people, money.
Percentages are of the parent and honest: a side product is a few percent, a main one half. When what was asked cannot live alone or does not exist there, possible is false and why says it in the words of whoever runs finance.
name: a name this new company would really take. domain: a plausible address no known company uses.`;

export async function spinOff(
  firmId: Id,
  what: string
): Promise<{ ok: true; id: Id } | { ok: false; message: string }> {
  const firm = getFirm(firmId);
  const holding = firm && holdingFor(firm);
  if (!firm?.business || !holding || !runs(firmId))
    return { ok: false, message: 'You no longer decide there.' };
  if (activeSeat(firmId))
    return { ok: false, message: 'Splitting the company is for its owners. Take it to the board.' };
  const answer = await brain.json({
    task: 'hq.spinoff',
    lane: 'live',
    system: SPIN,
    prompt: `<company>\n${insideOf(firm)}\nProducts: ${firm.about.products.map((p) => `${p.name}: ${p.what}`).join('; ')}\nDepartments: ${firm.departments.map((d) => `${d.name} (${d.count})`).join(', ')}\n</company>\n<asked by="${playerName()}">\n${oneLine(what).slice(0, 800)}\n</asked>`,
    schema: z.object({
      possible: z.boolean(),
      why: z.string(),
      name: z.string(),
      domain: z.string(),
      description: z.string(),
      percentOfRevenue: z.number(),
      percentOfStaff: z.number(),
      percentOfCash: z.number()
    })
  });
  if (!answer.possible || !answer.name.trim()) return { ok: false, message: answer.why.trim() };
  if (!getFirm(firmId)?.business || !runs(firmId))
    return { ok: false, message: 'You no longer decide there.' };
  const now = clock.now();
  const part = (percent: number, least = 0): number => clamp(percent / 100, least, 0.8);
  const [revenue, people, cash] = [
    part(answer.percentOfRevenue),
    part(answer.percentOfStaff, 0.01),
    part(answer.percentOfCash)
  ];
  const levels = levelsNow(firm, now)!;
  const heads = Math.max(1, Math.round(levels.headcount * people));
  const money = Math.round(Math.max(0, cashOf(firm, now) ?? 0) * cash);
  const id = `spin:${newId('co')}`;
  const domain = answer.domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/[^a-z0-9.-]/g, '');
  rememberActor({
    id,
    kind: 'org',
    name: answer.name.trim(),
    real: false,
    simulatable: true,
    handles: domain ? { email: domain } : {},
    website: domain ? `https://${domain}` : undefined,
    bio: answer.description.trim(),
    interests: [firm.about.sector],
    voice: 'plain and direct',
    traits: getActor(firmId)?.traits ?? {
      warmth: 0.5,
      skepticism: 0.5,
      humor: 0.3,
      generosity: 0.4,
      techSavvy: 0.7,
      temper: 0.3,
      activity: 0.6
    },
    reach: Math.round((getActor(firmId)?.reach ?? 1000) * 0.1),
    relation: { sentiment: 40, familiarity: 60, notes: [] }
  });
  if (money)
    book(firmId, { cents: -money, what: `Start capital for ${answer.name.trim()}`, kind: 'capital' });
  affect(firmId, { on: 'revenue', by: -revenue, rampDays: 0, why: `${answer.name.trim()} was spun off` });
  changeHeads(firmId, -heads, `${answer.name.trim()} was spun off`);
  const costs = levels.variable * revenue + (levels.payroll + levels.other) * people;
  setHolding({
    companyId: id,
    name: answer.name.trim(),
    domain: domain || undefined,
    share: holding.share,
    ...(holding.parent && { parent: holding.parent }),
    costCents: Math.round(holding.costCents * revenue),
    since: now,
    control: true,
    business: {
      description: answer.description.trim(),
      sector: firm.about.sector,
      revenueCents: Math.round(levels.revenue * revenue),
      profitCents: Math.round(levels.revenue * revenue - costs),
      growth: firm.business.growth,
      customers: Math.round(levels.customers * revenue),
      staff: heads,
      techStack: [],
      problems: []
    }
  });
  // The new books start with exactly what the old ones gave away. `setHolding` has just opened them.
  edit(id, (f) => void (f.seedCashCents = money));
  announce(
    firm,
    `${firm.name} spins off ${answer.name.trim()}`,
    `${answer.description.trim()} ${heads} people and ${usd(money, { compact: true })} go with it. ${playerName()} controls both.`,
    id
  );
  return { ok: true, id };
}
function announce(firm: Firm, title: string, facts: string, otherId?: Id): void {
  record({
    text: `${title}. ${facts}`,
    who: [firm.id, ...(otherId ? [otherId] : [])],
    public: true,
    weight: 0.5,
    mine: true
  });
  publishHeadline({
    title,
    facts,
    kind: 'other',
    about: 'player',
    actorId: firm.id,
    importance: importanceOf((levelsNow(firm)?.revenue ?? 0) * 12),
    tags: ['company', 'market']
  });
}

/* ------------------------------------------------------- shutting down -------------------------------------------- */

const NOTICE = 30;

/** Everybody is told; the lights go out in a month. Until then it can be called off. */
export function windDown(firmId: Id, words: string): void {
  const firm = getFirm(firmId);
  if (!firm || firm.kind !== 'held' || firm.windDownAt || !runs(firmId) || activeSeat(firmId)) return;
  const at = clock.now() + NOTICE * DAY;
  edit(firmId, (f) => {
    f.windDownAt = at;
    delete f.forSaleSince;
  });
  cancelTask(`hq.buyers:${firmId}`);
  schedule('hq.lights', { firmId }, { at, key: `hq.lights:${firmId}` });
  affect(firmId, { on: 'mood', by: -0.35, rampDays: 1, why: 'The company is being closed' });
  affect(firmId, { on: 'customers', by: -0.5, rampDays: NOTICE, why: 'Customers move on' });
  logged(firmId, playerName(), 'Announced the end of the company');
  const text = `${playerName()} announced that ${firm.name} shuts down on ${new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' })}. ${numbersLine(firm).split('.')[0]}.${words.trim() ? ` In their words: "${oneLine(words).slice(0, 240)}"` : ''}`;
  record({
    text,
    who: [firmId, ...activePeople(firm).map(({ id }) => id)],
    public: true,
    weight: 0.7,
    mine: true
  });
  publishHeadline({
    title: `${firm.name} is shutting down`,
    facts: text,
    kind: 'layoff',
    about: 'player',
    actorId: firmId,
    importance: importanceOf((levelsNow(firm)?.revenue ?? 0) * 24),
    tags: ['company', 'layoff']
  });
  tryService('agency')?.stir({
    actorIds: activePeople(firm)
      .slice(0, 5)
      .map(({ id }) => id),
    about: text,
    within: 4 * DAY
  });
}
export function callOffWindDown(firmId: Id): void {
  const firm = getFirm(firmId);
  if (!firm?.windDownAt || !runs(firmId)) return;
  cancelTask(`hq.lights:${firmId}`);
  const { windDownAt } = firm;
  edit(firmId, (f) => {
    delete f.windDownAt;
    // What was already lost stays lost; what had not happened yet does not happen.
    f.effects = f.effects.map((e) =>
      e.why === 'Customers move on'
        ? { ...e, by: e.by * clamp(1 - (windDownAt - clock.now()) / (NOTICE * DAY), 0, 1), rampDays: 0 }
        : e
    );
  });
  affect(firmId, { on: 'mood', by: 0.12, rampDays: 3, fadeDays: 60, why: 'The company goes on after all' });
  logged(firmId, playerName(), 'Called off the shutdown');
  record({
    text: `${playerName()} called off the shutdown of ${firm.name}.`,
    who: [firmId],
    public: true,
    weight: 0.4,
    mine: true
  });
}

/** Staff is paid first, then what is left goes to the owners by their part. */
export function lightsOut(firmId: Id, at: Ms): void {
  const firm = getFirm(firmId);
  const holding = firm && holdingFor(firm);
  if (!firm || !holding || !firm.windDownAt) return;
  const month = levelsNow(firm, at)?.payroll ?? 0;
  book(
    firmId,
    { cents: -Math.round(month * 1.5), what: 'Final pay and severance', kind: 'severance', at },
    true
  );
  const left = Math.max(0, cashOf(firm, at) ?? 0);
  const mine = Math.round(left * holding.share);
  const account = receivingAccount({});
  if (left) book(firmId, { cents: -left, what: 'Paid to the owners', kind: 'dividend', at }, true);
  const { parent } = holding;
  if (parent && left)
    book(parent.companyId, {
      cents: Math.round(left * parent.share),
      what: `What was left of ${firm.name}`,
      kind: 'merger',
      at
    });
  if (mine && account)
    credit({
      accountId: account.id,
      amountCents: mine,
      merchant: firm.name,
      memo: 'Liquidation',
      category: 'investment',
      ref: `hq:${firmId}`,
      at
    });
  endFirm(firmId, 'Shut down', at);
  setHolding({ ...holding, share: 0, control: false, parent: undefined });
  record({
    text: `${firm.name} closed for good. ${mine ? `${playerName()} got ${usd(mine)} out of what was left.` : parent && left ? `${parent.name} got ${usd(Math.round(left * parent.share))} out of what was left.` : 'Nothing was left for the owners.'}`,
    who: [firmId],
    public: true,
    weight: 0.6,
    mine: true,
    at
  });
}

/* --------------------------------------------------------- broke -------------------------------------------------- */

const PATIENCE = 45 * DAY;

/** A company without money misses payday, loses people, and after some weeks its creditors take it. */
export function checkMoney(firm: Firm, at: Ms): void {
  if (firm.kind === 'own' || !firm.business) return;
  const cash = cashOf(firm, at) ?? 0;
  if (cash >= 0) {
    if (firm.brokeSince) {
      edit(firm.id, (f) => void delete f.brokeSince);
      affect(firm.id, {
        on: 'mood',
        by: 0.1,
        rampDays: 3,
        fadeDays: 90,
        why: 'Everybody was paid after all',
        at
      });
    }
    return;
  }
  if (!firm.brokeSince) {
    edit(firm.id, (f) => void (f.brokeSince = at));
    affect(firm.id, { on: 'mood', by: -0.2, rampDays: 5, why: 'Pay did not arrive', at });
    affect(firm.id, {
      on: 'reputation',
      by: -0.12,
      rampDays: 20,
      fadeDays: 200,
      why: 'Bills are not paid',
      at
    });
    const lead = boss(firm);
    const text = `${firm.name} is out of money: ${usd(cash, { compact: true })}. Pay and bills could not be covered.`;
    record({ text, who: [firm.id, ...activePeople(firm).map(({ id }) => id)], weight: 0.6, mine: true, at });
    if (lead)
      tryService('agency')?.stir({
        actorIds: activePeople(firm)
          .slice(0, 4)
          .map(({ id }) => id),
        about: text,
        within: 3 * DAY
      });
    tell(firm, { title: 'Out of money', body: text, path: '/finance', at });
    return;
  }
  if (at - firm.brokeSince < PATIENCE) return;
  const holding = holdingFor(firm);
  endFirm(firm.id, 'Insolvent. An administrator runs it now', at);
  if (holding) setHolding({ ...holding, share: 0, control: false, parent: undefined });
  const text = `${firm.name} filed for insolvency after ${playerName()} let it run out of money. Creditors are owed ${usd(-cash, { compact: true })}, and the owner's shares are worthless.`;
  record({ text, who: [firm.id], public: true, weight: 0.75, mine: true, at });
  publishHeadline({
    title: `${firm.name} files for insolvency`,
    facts: text,
    kind: 'bankruptcy',
    about: 'player',
    actorId: firm.id,
    importance: importanceOf(-cash * 6),
    tags: ['company', 'bankruptcy'],
    at
  });
}

/** A holding that is gone, or not a majority any more, ends the rights that came with it. */
export function onHolding(holding: Holding): void {
  const firm = hq.get().firms[holding.companyId];
  if (firm && !firm.endedAt && !holding.control)
    endFirm(firm.id, getSeat(firm.id)?.endReason ?? 'You no longer control the company');
}
export const isHeld = (id: Id): boolean => !!holdings.get().items[id]?.control;

export const startExit = (): Unsubscribe[] => [
  bus.on('agreement.changed', ({ agreement, event }) => onContract(agreement, event)),
  onTask('hq.buyers', async ({ firmId }, task) => {
    const firm = getFirm(firmId);
    if (!firm?.forSaleSince || !runs(firmId)) return;
    if (!brainAvailable('react')) return { retryIn: 30 * MINUTE };
    try {
      await findBuyers(firm, task.at);
    } catch (error) {
      return later(error);
    }
  }),
  onTask('hq.closing', ({ firmId, bidId }, task) => {
    if (closeSale(firmId, bidId, task.at)) return;
    const firm = getFirm(firmId);
    // Without a bank account there is nowhere to pay to: the buyer waits.
    if (firm && !firm.endedAt && holdingFor(firm) && !receivingAccount({})) return { retryIn: 12 * HOUR };
  }),
  onTask('hq.lights', ({ firmId }, task) => lightsOut(firmId, task.at))
];
