import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { actorCard, getActor, noteAbout, rememberActor } from '@/world/actors';
import {
  declineAgreement,
  endAgreement,
  extendObligation,
  getAgreement,
  meetObligation,
  offerAgreement,
  payObligation,
  receivingAccount,
  signAgreement,
  withdrawAgreement
} from '@/world/agreements';
import { worldBrief } from '@/world/brief';
import { deliverEmail } from '@/world/comms';
import { publishHeadline } from '@/world/headlines';
import { holdingOf, setHolding } from '@/world/holdings';
import { roleIn } from '@/world/inname';
import { availableCents, credit, debit, money, usd } from '@/world/money';
import { findOrg, orgActor, orgOf } from '@/world/orgs';
import { playerName } from '@/world/player';
import { addBusinessDays } from '../engine/calendar';
import { quoteNow } from '../engine/book';
import { disclose, knownFacts, listedActor, listedOrg, tickerOf } from '../engine/register';
import { addJump } from '../engine/jumps';
import { setListing } from './listings';
import { drawUp, listingOf, watchTerms } from './papers';
import { diligenceTime, monthlyPayment, requirements, tendered } from './rules';
import {
  boardAgreed,
  boardCard,
  boardNeeded,
  buyerMail,
  buyerName,
  buyerPerson,
  buyerRole,
  purse
} from './buyer';
import { accepted, booksOf, filingOf, ownersTurn, situationOf } from './situation';
import {
  change,
  DEAL_ROOM,
  deals,
  factsOf,
  getPursuit,
  isRunning,
  onMarket,
  ownedBefore,
  percent,
  priceOf,
  startPursuit,
  urlOf
} from './state';
import { addLine, checkLater, nudge } from './talk';
import { worthOf } from './worth';
import type { Listing } from './listings';
import type { ApprovalKind } from './rules';
import type { Approval, Finance, Pursuit } from './state';
import type { ChargeResult } from '@/contracts/money';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'market.worth': { id: Id };
    'market.findings': { id: Id };
    'market.diligence': { id: Id };
    'market.approval': { id: Id; approvalId: Id };
    /** The buyer's own board, asked before anything is signed. */
    'market.ownBoard': { id: Id };
    'market.tender': { id: Id };
    'market.board': { id: Id };
    'market.repay': { agreementId: Id; obligationId: Id };
  }
}

const now = (): Ms => clock.now();
const big = (cents: Cents): string => usd(cents, { compact: cents >= 100_000_000 });
const ADVISER = { name: 'Fairbairn Vale', email: `dealroom@${DEAL_ROOM}` };

/** How much the world cares about a deal of this size. */
export const importanceOf = (cents: Cents): number =>
  clamp(0.02 + 0.13 * Math.log10(Math.max(1, cents / 10_000_000)), 0.01, 0.95);

/* -------------------------------------------------------- talks -------------------------------------------------- */

/** Works out what it is worth, so nobody at the table can be talked below it. */
export async function learnWorth(id: Id): Promise<void> {
  const p = getPursuit(id);
  if (!p) return;
  const listing = listingOf(p);
  if (listing) {
    change(id, (d) => {
      d.worthCents = listing.askCents;
      d.basis = `Asking price ${usd(listing.askCents)}.`;
    });
    return;
  }
  const worth = await worthOf(p.companyId);
  if (worth)
    change(id, (d) => {
      d.worthCents = worth.cents;
      d.basis = worth.basis;
      d.controller = worth.controller;
    });
}

export function openTalks(id: Id, line?: string): void {
  const first = getPursuit(id)?.stage === 'opening' ? 'Talks opened' : undefined;
  const p = change(id, (d) => void (d.stage = first ? 'talks' : d.stage), line ?? first);
  if (!p.worthCents) schedule('market.worth', { id }, { in: 0, key: `worth:${id}` });
  checkLater(id);
  if (!onMarket(p) && first) invite(p);
}

/** The founder of a small company lets the buyer see who they are and what is in the books. */
export function openBooks(p: Pursuit, listing: Listing): void {
  setListing(listing.id, (l) => void (l.access = 'granted'));
  change(p.id, (d) => void Object.assign(d, { name: listing.name, domain: listing.domain }));
  openTalks(p.id, `${listing.founder.name} opened the private details`);
}

/** The adviser's deal room keeps the papers of every larger deal. */
function invite(p: Pursuit): void {
  addLine(p.id, { from: 'note', text: `Deal room opened by Fairbairn Vale for the talks about ${p.name}.` });
  deliverEmail({
    to: buyerMail(p),
    from: ADVISER,
    subject: `You have been given access to the deal room: ${p.name}`,
    text: `${buyerPerson(p)},\n\nFairbairn Vale runs the deal room for the talks about ${p.name}. Letters, documents, questions, financing and approvals are kept there until closing.\n\nOpen the deal room: ${urlOf(p)}\n\nAccess is personal. Everything in it is confidential.\n\nFairbairn Vale\nMergers & Acquisitions`,
    category: 'updates',
    important: true
  });
}

export function agree(id: Id, cents: Cents): void {
  const p = getPursuit(id);
  if (!p) return;
  const later = p.stage === 'diligence' || p.stage === 'signing';
  change(id, (d) => void (d.agreedCents = cents), `Price agreed: ${usd(cents)} for ${percent(p.share)}`);
  drawUp(id, later ? 'contract' : 'letter', p.listingId ? HOUR : 5 * HOUR);
  checkLater(id, 9 * DAY);
}

export function over(id: Id, reason: string, at: Ms = now()): void {
  const p = getPursuit(id);
  if (!p || !isRunning(p)) return;
  change(
    id,
    (d) => {
      d.stage = 'over';
      d.ended = { at, reason };
      for (const f of d.finance) if (f.status !== 'funded') f.status = 'gone';
    },
    reason,
    at
  );
  for (const agreementId of [p.letterId, p.contractId, p.ndaId]) {
    const agreement = agreementId && getAgreement(agreementId);
    if (!agreement) continue;
    if (agreement.status === 'offered') withdrawAgreement(agreement.id, reason, at);
    else if (agreement.status === 'signed' && agreementId !== p.ndaId)
      endAgreement(agreement.id, 'terminated', reason, at);
  }
  if (p.listingId)
    setListing(p.listingId, (l) => void (l.status = l.status === 'under_offer' ? 'live' : l.status));
  if (p.ticker && p.known) unwindJump(p, at);
}

/** What the bid added to the share price goes away with the bid. */
function unwindJump(p: Pursuit, at: Ms): void {
  if (!p.ticker || !p.agreedCents) return;
  addJump({
    ticker: p.ticker,
    at,
    move: -0.12,
    lasting: 0.6,
    halfLife: 6 * DAY,
    why: `The bid of ${buyerName(p)} is off`
  });
}

export function walkAway(id: Id): void {
  const p = getPursuit(id);
  if (!p) return;
  const contract = getAgreement(p.contractId ?? '');
  // A signed purchase agreement cannot be left like a chat.
  if (contract?.status === 'signed') return;
  if (contract?.status === 'offered') declineAgreement(contract.id, 'The buyer walked away');
  over(id, `${playerName()} ended the talks`);
  noteAbout(
    p.companyId,
    `The player ended the talks about buying ${p.name}.`,
    p.stage === 'diligence' || p.stage === 'signing' ? -8 : -2
  );
}

/* ----------------------------------------------------- due diligence ---------------------------------------------- */

const Findings = z.object({
  findings: z
    .array(
      z.object({
        title: z.string().describe('at most 8 words'),
        detail: z
          .string()
          .describe('two or three sentences: what the document shows, with numbers and dates'),
        document: z.string().describe('file it was found in, like "Customer contracts Q3.xlsx"'),
        severity: z.enum(['low', 'medium', 'high']),
        costUsd: z.number().describe('what it could cost the new owner; 0 when it cannot be put in money')
      })
    )
    .describe('2 to 5')
});

const DILIGENCE = `You are the buyer's team going through the documents of a company before a purchase. You report what the documents really show, the way accountants, lawyers and engineers do: contracts that end when ownership changes, revenue booked early, lawsuits, unpaid tax, licences, key people without contracts, old systems, dependence on one supplier or customer, pending investigations, or simply that something is in better order than claimed.
Everything must fit this company, its size and business. For a company that really exists, stay with things that are plausible and publicly discussed about it or follow from its business; never accuse a real person of a crime. When the block says what only the seller knows, those are what you find, in the documents that prove them. Not everything is bad: most findings are manageable, a few change the price, seldom one should stop the deal.`;

async function investigate(id: Id): Promise<void> {
  const p = getPursuit(id);
  if (!p || p.stage !== 'diligence' || p.findings.length) return;
  const { findings } = await brain.json({
    task: 'market.diligence',
    lane: 'react',
    system: DILIGENCE,
    prompt: `${worldBrief({ only: [], news: 4 })}\n${await booksOf(p)}\nFindings go to ${buyerName(p)}, who wants to buy ${percent(p.share)}.`,
    schema: Findings
  });
  // The end of the reading time may have asked for the same report while this one was written, or the deal is over.
  const still = getPursuit(id);
  if (still?.stage !== 'diligence' || still.findings.length) return;
  const most = (p.agreedCents ?? 0) * 0.3;
  const at = now();
  change(
    id,
    (d) => {
      d.findings = findings.slice(0, 5).map(({ costUsd, ...f }) => ({
        ...f,
        id: newId('fnd'),
        costCents: Math.round(clamp(costUsd * 100, 0, most)),
        at
      }));
    },
    `${findings.length} findings from due diligence`
  );
  tell(
    p,
    'Findings from due diligence',
    `The documents of ${p.name} have been read. ${findings.length} points need your attention:\n\n${findings.map((f) => `- ${f.title}`).join('\n')}`
  );
}

function tell(p: Pursuit, subject: string, text: string, at?: Ms): void {
  deliverEmail({
    to: buyerMail(p),
    from: onMarket(p) ? { name: 'Acquire.com', email: 'deals@acquire.com' } : ADVISER,
    brand: onMarket(p) ? 'acquire' : undefined,
    subject: `${p.name}: ${subject}`,
    text: `${text}\n\n${urlOf(p)}`,
    category: 'updates',
    important: true,
    at
  });
}

function startDiligence(p: Pursuit, at: Ms): void {
  const lasts = diligenceTime(p.agreedCents ?? 0, !!p.listingId);
  change(
    p.id,
    (d) => {
      d.stage = 'diligence';
      d.diligenceEndsAt = at + lasts;
      d.exclusiveUntil = at + (p.listingId ? 21 : 45) * DAY;
      d.rivals = [];
    },
    'Letter of intent signed. Due diligence started',
    at
  );
  if (p.listingId)
    setListing(p.listingId, (l) => {
      l.status = 'under_offer';
      l.access = 'granted';
    });
  schedule('market.findings', { id: p.id }, { at: at + lasts * 0.55, key: `findings:${p.id}` });
  schedule('market.diligence', { id: p.id }, { at: at + lasts, key: `diligence:${p.id}` });
  tell(
    p,
    'The documents are open',
    `Your letter of intent is signed. The documents of ${p.name} are open to you and your advisers until ${new Date(at + lasts).toLocaleDateString('en-US', { dateStyle: 'long' })}. You can ask questions at any time.`,
    at
  );
}

/** The buyer is satisfied (or tired of reading) and wants the contract. */
export function askForContract(id: Id): string | null {
  const p = getPursuit(id);
  if (p?.stage !== 'diligence') return 'There is nothing to sign yet.';
  if (!p.findings.length && (p.diligenceEndsAt ?? 0) > now()) return 'The documents are still being read.';
  change(id, () => undefined, 'Purchase agreement requested');
  drawUp(id, 'contract', p.listingId ? HOUR : DAY);
  return null;
}

/* ------------------------------------------------------- approvals ------------------------------------------------ */

function startApprovals(p: Pursuit, at: Ms): void {
  const needed = requirements(factsOf(p));
  if (!needed.length) {
    change(p.id, (d) => void (d.stage = 'closing'), 'Purchase agreement signed', at);
    return;
  }
  const approvals: Approval[] = needed.map((need) => {
    const org = need.domain ? findOrg(need.domain) : undefined;
    const r = rng(`${p.id}:${need.body}`);
    // The own board has decided before anything was signed: nobody asks it twice.
    if (need.kind === 'own' && boardAgreed(p, p.agreedCents ?? 0))
      return {
        ...need,
        id: newId('apv'),
        dueAt: at,
        status: p.board!.status === 'conditions' ? 'conditions' : 'approved',
        statement: p.board!.statement,
        decidedAt: p.board!.decidedAt
      };
    return {
      ...need,
      id: newId('apv'),
      actorId: org && orgActor(org).id,
      dueAt: at + need.days * DAY * (0.75 + 0.25 * r.next()),
      status: 'waiting'
    };
  });
  change(
    p.id,
    (d) => {
      d.stage = 'approvals';
      d.approvals = approvals;
    },
    `Purchase agreement signed. ${approvals.length === 1 ? '1 approval' : `${approvals.length} approvals`} needed`,
    at
  );
  for (const { id, dueAt, status } of approvals)
    if (status === 'waiting')
      schedule('market.approval', { id: p.id, approvalId: id }, { at: dueAt, key: `approval:${id}` });
  goPublic(p.id, at);
  settled(p.id, at);
}

/** All of them have agreed, and nobody has ended the deal meanwhile. */
function settled(id: Id, at: Ms): void {
  const p = getPursuit(id);
  if (
    p?.stage === 'approvals' &&
    p.approvals.every(({ status }) => status === 'approved' || status === 'conditions')
  )
    readyToClose(p, at);
}

const Verdict = z.object({
  decision: z.enum(['approve', 'conditions', 'reject', 'longer']),
  statement: z
    .string()
    .describe('the decision in their own words, two to four sentences, with the reason that decided it'),
  condition: z.string().nullable().describe('with "conditions": what the buyer has to accept, one sentence')
});

const VERDICT = `You are the body that has to approve the purchase of a company, or of a part of it. Decide on the merits, exactly as this body would, with its legal task, its politics and its memory of the buyer.
A board looks at price, certainty of the money, staff and its own future. Investors look at the price against what they paid and hope for. A competition authority asks whether customers lose a choice; when one of the few large companies of a field wants to buy another of them, it looks for months and mostly forbids it. Foreign investment control asks who gets the technology, the data and the people, and states that guard their champions usually say no to foreign control, or take years; small stakes and harmless businesses pass quickly. A buyer nobody has heard of, or one with a record of broken deals or safety problems, is looked at much harder.
"longer" opens a second, deeper look and is possible once. "conditions" lets it pass with something the buyer must accept.`;

/* ------------------------------------------------- the own board ------------------------------------------------- */

const Resolution = z.object({
  finance: z
    .string()
    .describe(
      'the head of finance, in the first person: what this price does to the books and whether it is worth it, two sentences'
    ),
  legal: z
    .string()
    .describe(
      'the general counsel, in the first person: what stands in the way of closing and what must be in the contract, two sentences'
    ),
  decision: z.enum(['approve', 'conditions', 'reject']),
  statement: z
    .string()
    .describe('the resolution in their own words, two to four sentences, with the reason that decided it'),
  condition: z.string().nullable().describe('with "conditions": what the head has to see to, one sentence'),
  upToUsd: z
    .number()
    .nullable()
    .describe(
      'the highest price in dollars this yes covers, when it is another one than was asked for; otherwise null'
    )
});

const RESOLVES = `You are the board of a company. Its head wants it to buy another company and asks for your resolution, because the price is above what they may decide alone. First your head of finance and your general counsel tell you what they think, each from their own desk and not always of one mind; then you decide.
Weigh the price against what the company to be bought is worth and against the money that is there, what the purchase brings, what it distracts from, and how far you trust the head. You may say yes, no, yes under a condition, or yes only up to another price. The order in which such a purchase goes is fixed: first both sides settle on a price, then a letter of intent that binds nobody opens the books of the other company, then the accountants go through them, and only the purchase agreement binds. So nobody can show you audited books before the letter of intent. Your vote is about the price: a yes allows the head to go up to it. A condition says what the books have to show or the purchase agreement has to contain, never what has to be there before the letter of intent. Whoever does not want to pay that price names another one, or says no. You are neither against buying nor for it: most boards approve a sensible purchase that the company can pay, and turn down one that eats its reserves or that nobody has explained.`;

/** Its own board votes on a price. `at` is the price the yes may cover at most when they name none. */
async function resolve(
  p: Pursuit,
  cents: Cents
): Promise<Omit<NonNullable<Pursuit['board']>, 'askedAt' | 'dueAt'>> {
  const { finance, legal, decision, statement, condition, upToUsd } = await brain.json({
    task: 'market.approval',
    lane: 'react',
    system: RESOLVES,
    effort: 'medium',
    prompt: [
      worldBrief(),
      `<body>\nBoard of ${buyerName(p)}.\n${boardCard(p)}\n</body>`,
      situationOf({ ...p, approvals: [], board: undefined }),
      `The head asks for a resolution to buy ${percent(p.share)} of ${p.name} for ${usd(cents)}. ${buyerName(p)} has ${big(purse(p))}${purse(p) > cents ? `: the price is ${Math.max(1, Math.round((cents / purse(p)) * 100))}% of that` : ', which is less than the price'}.${p.planned ? ' It would be a public offer to all shareholders, over the head of the board there.' : ''}`
    ].join('\n'),
    schema: Resolution
  });
  const limit = upToUsd && upToUsd > 0 ? Math.round(upToUsd * 100) : cents;
  return {
    cents,
    status:
      decision === 'reject'
        ? 'rejected'
        : decision === 'conditions' || limit < cents
          ? 'conditions'
          : 'approved',
    limitCents: limit,
    statement: [statement.trim(), condition?.trim()].filter(Boolean).join(' Condition: '),
    finance: finance.trim(),
    legal: legal.trim(),
    decidedAt: now()
  };
}

/** The head asks before anybody signs. The board meets within two days. */
export function askOwnBoard(id: Id): void {
  const p = getPursuit(id);
  const cents = p && (p.planned ? p.bidCents : priceOf(p));
  if (!p || !cents || !isRunning(p) || p.board?.status === 'waiting' || !boardNeeded(p, cents)) return;
  const dueAt = now() + (14 + 24 * rng(`board:${id}:${cents}`).next()) * HOUR;
  change(
    id,
    (d) => void (d.board = { cents, askedAt: now(), dueAt, status: 'waiting' }),
    `The board of ${buyerName(p)} was asked for ${usd(cents)}`
  );
  schedule('market.ownBoard', { id }, { at: dueAt, key: `ownBoard:${id}` });
}

async function ownBoardDecides(id: Id, at: Ms): Promise<void> {
  const p = getPursuit(id);
  if (!p?.board || p.board.status !== 'waiting' || !isRunning(p)) return;
  const verdict = await resolve(p, p.board.cents);
  const still = getPursuit(id);
  // Somebody else sits in the chair by now, or the talks have ended.
  if (!still?.board || still.board.status !== 'waiting' || !isRunning(still) || !buyerRole(still)) return;
  const limit = verdict.limitCents ?? verdict.cents;
  const said =
    verdict.status === 'rejected'
      ? 'said no'
      : limit < verdict.cents
        ? `agrees up to ${usd(limit)}`
        : 'agrees';
  change(
    id,
    (d) => void (d.board = { ...d.board!, ...verdict, decidedAt: at }),
    `The board of ${buyerName(p)} ${said}`,
    at
  );
  tell(
    still,
    `Your board ${said}`,
    `${verdict.statement}\n\nThe finance chief: ${verdict.finance}\n\nThe general counsel: ${verdict.legal}`,
    at
  );
  const after = getPursuit(id)!;
  if (after.planned && after.stage !== 'tender') {
    if (!boardAgreed(after, after.board!.cents))
      return over(id, `The board of ${buyerName(p)} ${said}. The offer was not published.`, at);
    const { perShare, share } = after.planned;
    const result = launchTender({
      companyId: after.companyId,
      share,
      perShare,
      buyerId: after.buyer?.companyId
    });
    if (!result.ok) over(id, result.message, at);
    return;
  }
  // The seller sees the resolution, not how far it would have gone.
  if (boardAgreed(after, verdict.cents) && after.stage !== 'opening')
    addLine(id, {
      from: 'note',
      at,
      text: `The board of ${buyerName(p)} has resolved on the purchase for ${usd(verdict.cents)}. The resolution is in the deal room.`
    });
}

async function decide(id: Id, approvalId: Id, at: Ms): Promise<void> {
  const p = getPursuit(id);
  const approval = p?.approvals.find((a) => a.id === approvalId);
  if (p?.stage !== 'approvals' || approval?.status !== 'waiting') return;
  const own = approval.kind === 'own';
  const actor = own ? undefined : getActor(approval.actorId ?? p.companyId);
  const resolution = own ? await resolve(p, p.agreedCents ?? 0) : undefined;
  const verdict: z.infer<typeof Verdict> =
    (resolution && {
      decision:
        resolution.status === 'rejected' || resolution.limitCents! < (p.agreedCents ?? 0)
          ? 'reject'
          : resolution.status === 'conditions'
            ? 'conditions'
            : 'approve',
      statement: resolution.statement!,
      condition: null
    }) ??
    (await holdersVote(p, approval)) ??
    (await brain.json({
      task: 'market.approval',
      lane: 'react',
      system: VERDICT,
      effort: 'medium',
      prompt: [
        worldBrief(),
        `<body>\n${approval.body}. Why it is asked: ${approval.why}.\n${actor ? actorCard(actor) : ''}\n</body>`,
        approval.kind === 'competition' || approval.kind === 'investment'
          ? await filingOf(p)
          : situationOf({ ...p, approvals: [] }),
        approval.extended
          ? 'This is the second, deeper look: it ends now with a decision, "longer" is not possible.'
          : ''
      ].join('\n'),
      schema: Verdict
    }));
  // They think for a while. Whoever was voted out or called it off meanwhile has no deal any more to decide on.
  const still = getPursuit(id);
  if (still?.stage !== 'approvals' || still.approvals.find((a) => a.id === approvalId)?.status !== 'waiting')
    return;
  const statement = [verdict.statement.trim(), verdict.condition?.trim()]
    .filter(Boolean)
    .join(' Condition: ');
  if (verdict.decision === 'longer' && !approval.extended) {
    const dueAt = at + Math.max(20, approval.days * 1.5) * DAY;
    change(
      id,
      (d) => {
        const target = d.approvals.find((a) => a.id === approvalId);
        if (target) Object.assign(target, { extended: true, dueAt, statement });
      },
      `${approval.body} opened a second review`,
      at
    );
    schedule('market.approval', { id, approvalId }, { at: dueAt, key: `approval:${approvalId}` });
    tell(p, `${approval.body} takes a closer look`, statement, at);
    return;
  }
  const status =
    verdict.decision === 'reject'
      ? 'rejected'
      : verdict.decision === 'conditions'
        ? 'conditions'
        : 'approved';
  change(
    id,
    (d) => {
      const target = d.approvals.find((a) => a.id === approvalId);
      if (target) Object.assign(target, { status, statement, decidedAt: at });
      if (resolution) d.board = { askedAt: approval.dueAt, dueAt: approval.dueAt, ...resolution };
    },
    `${approval.body}: ${status}`,
    at
  );
  tell(p, `Decision of ${approval.body}`, statement, at);
  if (status === 'rejected') {
    if (approval.kind === 'competition' || approval.kind === 'investment')
      publishHeadline({
        title: `${actor?.name ?? approval.body} blocks ${buyerName(p)}'s purchase of ${p.name}`,
        facts: `${approval.body} decided on the purchase of ${percent(p.share)} of ${p.name} for ${big(p.agreedCents ?? 0)}. ${statement}`,
        kind: 'legal',
        about: 'player',
        actorId: approval.actorId,
        importance: importanceOf(p.agreedCents ?? 0),
        tags: ['takeover', 'regulation'],
        at
      });
    return over(id, `${approval.body} said no: ${verdict.statement.trim()}`, at);
  }
  settled(id, at);
}

/** Holders of a listed company are a crowd: what they do follows from the premium. */
async function holdersVote(p: Pursuit, approval: Approval): Promise<z.infer<typeof Verdict> | null> {
  if (approval.kind !== 'holders' || !p.ticker || !p.agreedCents) return null;
  const quote = quoteNow(p.ticker);
  const shares = knownFacts(p.ticker)?.sharesOutstanding;
  if (!quote || !shares) return null;
  // The price already runs towards the bid; the premium is measured against the share without it.
  const offer = p.agreedCents / 100 / (shares * p.share);
  const yes = tendered({ offer, price: quote.realPrice, board: 'for' });
  return {
    decision: yes > 0.5 ? 'approve' : 'reject',
    statement: `${(yes * 100).toFixed(1)}% of the votes cast were in favour of the offer of $${offer.toFixed(2)} per share.`,
    condition: null
  };
}

function readyToClose(p: Pursuit, at: Ms): void {
  if (!isRunning(getPursuit(p.id) ?? p)) return;
  change(p.id, (d) => void (d.stage = 'closing'), 'All approvals are in. The price is due', at);
  const contract = getAgreement(p.contractId ?? '');
  const duty = contract?.obligations.find(({ check }) => check?.kind === 'payment');
  if (contract && duty) extendObligation(contract.id, duty.id, addBusinessDays(at, 5), undefined, at);
  tell(
    p,
    'Everything is approved',
    `All approvals for ${p.name} are in. The price of ${usd(p.agreedCents ?? 0)} is due within five business days. If it does not arrive, the termination fee in the agreement falls due.`,
    at
  );
}

/** The world hears about it. */
export function goPublic(id: Id, at: Ms = now()): void {
  const p = getPursuit(id);
  if (!p || p.known || p.listingId) return;
  const cents = p.agreedCents ?? p.bidCents;
  change(id, (d) => void (d.known = true), undefined, at);
  publishHeadline({
    title: `${buyerName(p)} agrees to buy ${p.share > 0.95 ? '' : `${percent(p.share)} of `}${p.name}${cents ? ` for ${big(cents)}` : ''}`,
    facts: `The purchase agreement covers ${percent(p.share)} of ${p.name}${cents ? ` for ${usd(cents)}` : ''}. Still needed: ${p.approvals.map(({ body }) => body).join(', ') || 'nothing but the money'}.`,
    kind: 'other',
    about: 'player',
    actorId: p.companyId,
    importance: importanceOf(cents ?? 0),
    // The effect on the share is known exactly, nobody needs to judge it.
    tags: ['takeover', 'market'],
    at
  });
  if (p.ticker && cents) runTowards(p, cents, at);
}

/** A target trades close to the offer, less the doubt that it closes. */
function runTowards(p: Pursuit, cents: Cents, at: Ms): void {
  const quote = p.ticker ? quoteNow(p.ticker) : undefined;
  const shares = p.ticker ? knownFacts(p.ticker)?.sharesOutstanding : undefined;
  if (!quote || !shares || !p.ticker || p.share <= 0.5) return;
  const premium = cents / 100 / (shares * p.share) / quote.price - 1;
  addJump({
    ticker: p.ticker,
    at,
    move: premium * 0.75,
    lasting: 1,
    halfLife: 30 * DAY,
    why: `${buyerName(p)} bids for the company`
  });
}

/* ------------------------------------------------------- money --------------------------------------------------- */

export function acceptFinance(id: Id, financeId: Id): void {
  change(
    id,
    (d) => {
      const target = d.finance.find((f) => f.id === financeId);
      if (target?.status === 'offered') target.status = 'accepted';
    },
    'Financing accepted'
  );
}

const missing = (p: Pursuit): Cents => Math.max(0, (p.agreedCents ?? 0) - accepted(p));

export type Closing =
  ChargeResult | { ok: true; txnId: string } | { ok: false; reason: 'not_ready'; message: string };

/** Pays the price: the backers' money first, the rest from this account. Everything or nothing. */
export function payPrice(id: Id, accountId: Id): Closing {
  const p = getPursuit(id);
  const contract = getAgreement(p?.contractId ?? '');
  const duty = contract?.obligations.find(({ by, check }) => by === 'player' && check?.kind === 'payment');
  if (p?.stage !== 'closing' || !contract || !duty || !p.agreedCents)
    return { ok: false, reason: 'not_ready', message: 'The price is not due yet.' };
  if (p.buyer) return payFromBooks(p, contract.id, duty.id);
  const account = money.get().accounts[accountId];
  if (!account || availableCents(account) < missing(p))
    return {
      ok: false,
      reason: 'insufficient_funds',
      message: `This account does not have the ${usd(missing(p))} that is still needed.`
    };
  const backers = p.finance.filter(({ status }) => status === 'accepted');
  for (const f of backers)
    credit({
      accountId,
      amountCents: f.cents,
      merchant: f.name,
      memo: `Financing for ${p.name}`,
      category: f.kind === 'loan' ? 'loan' : 'investment',
      ref: `deal:${id}:${f.id}`
    });
  change(id, (d) => {
    for (const f of d.finance) if (f.status === 'accepted') f.status = 'funded';
  });
  const result = payObligation(contract.id, duty.id, { accountId });
  if (!result.ok) {
    for (const f of backers)
      debit({
        accountId,
        amountCents: f.cents,
        merchant: f.name,
        memo: 'Returned, the purchase did not close',
        category: f.kind === 'loan' ? 'loan' : 'investment',
        ref: `deal:${id}:${f.id}`
      });
    change(id, (d) => {
      for (const f of d.finance) if (backers.some((b) => b.id === f.id)) f.status = 'accepted';
    });
  }
  return result;
}

/** A company pays from its own books, after what backers put in. */
function payFromBooks(p: Pursuit, contractId: Id, dutyId: Id): Closing {
  const { companyId, name } = p.buyer!;
  const rest = missing(p);
  const paid =
    !!buyerRole(p) &&
    (rest === 0 ||
      tryService('hq')?.book({
        companyId,
        cents: -rest,
        what: `Purchase of ${percent(p.share)} of ${p.name}`,
        kind: 'merger'
      }));
  if (!paid)
    return {
      ok: false,
      reason: 'insufficient_funds',
      message: `${name} does not have the ${usd(rest)} that is still needed.`
    };
  change(p.id, (d) => {
    for (const f of d.finance) if (f.status === 'accepted') f.status = 'funded';
  });
  meetObligation(contractId, dutyId, `${usd(p.agreedCents ?? 0)} paid by ${name}`, {
    amountCents: p.agreedCents
  });
  return { ok: true, txnId: `books:${p.id}` };
}

/** The loan starts running: a contract like any other, with a payment every month. */
function startLoan(p: Pursuit, f: Finance, at: Ms): void {
  const payment = monthlyPayment(f.cents, f.percent, f.months);
  const agreement = offerAgreement({
    kind: 'loan',
    title: `Loan for the purchase of ${p.name}`,
    counterpartyId: f.actorId,
    counterpartyName: f.name,
    owner: 'market',
    ref: p.id,
    companyId: p.buyer?.companyId,
    text: `# Loan Agreement\n\n${f.name} lends ${buyerName(p)} **${usd(f.cents)}** for the purchase of ${p.name}.\n\n- Interest: ${f.percent}% per year\n- ${f.months} monthly payments of ${usd(payment)}\n- Security: the shares bought with it\n\nIf a payment is missed and not made good, the whole rest falls due.`,
    obligations: [
      {
        by: 'player',
        text: `Monthly payment of ${usd(payment)} to ${f.name}`,
        dueInMs: 30 * DAY,
        everyMs: 30 * DAY,
        times: f.months,
        check: { kind: 'payment', amountCents: payment }
      }
    ],
    penaltyCents: Math.round(f.cents * 0.85),
    at
  });
  const signed = signAgreement(agreement.id, playerName(), at);
  change(p.id, (d) => {
    const target = d.finance.find((x) => x.id === f.id);
    if (target) target.agreementId = agreement.id;
  });
  const duty = signed?.obligations[0];
  if (duty?.dueAt)
    schedule(
      'market.repay',
      { agreementId: agreement.id, obligationId: duty.id },
      { at: duty.dueAt - HOUR, key: `repay:${agreement.id}` }
    );
}

/** Standing order. When the account is empty the lender's own default process takes over. */
function repay(agreementId: Id, obligationId: Id, at: Ms): void {
  const agreement = getAgreement(agreementId);
  if (agreement?.status !== 'signed') return;
  const buyer = getPursuit(agreement.ref)?.buyer;
  const rate = agreement.obligations.find((o) => o.id === obligationId)?.check;
  if (buyer) {
    const cents = rate?.kind === 'payment' ? rate.amountCents : 0;
    const what = `${agreement.counterpartyName}: ${agreement.title}`;
    if (tryService('hq')?.book({ companyId: buyer.companyId, cents: -cents, what, kind: 'other', at }))
      meetObligation(agreementId, obligationId, `${usd(cents)} paid by ${buyer.name}`, {
        at,
        amountCents: cents
      });
  } else {
    const account = receivingAccount(agreement);
    if (!account) return;
    payObligation(agreementId, obligationId, { accountId: account.id }, at);
  }
  const duty = getAgreement(agreementId)?.obligations.find((o) => o.id === obligationId);
  if (getAgreement(agreementId)?.status !== 'signed' || !duty?.dueAt) return;
  const next = duty.dueAt - HOUR > at ? duty.dueAt - HOUR : at + DAY;
  schedule('market.repay', { agreementId, obligationId }, { at: next, key: `repay:${agreementId}` });
}

/* ------------------------------------------------------- closing ------------------------------------------------- */

/** The money has arrived: the shares change hands, and everybody hears about it. */
export function complete(id: Id, at: Ms): void {
  const p = getPursuit(id);
  if (!p || p.stage !== 'closing') return;
  const listing = listingOf(p);
  const partners = p.finance.filter(({ kind, status }) => kind === 'equity' && status === 'funded');
  const given = partners.reduce((sum, f) => sum + f.percent / 100, 0);
  const share = p.share * (1 - given);
  const price = p.agreedCents ?? 0;
  const own =
    price -
    p.finance.reduce((sum, f) => (f.status === 'funded' && f.kind === 'equity' ? sum + f.cents : sum), 0);
  const org = !listing && getActor(p.companyId) ? orgOf(getActor(p.companyId)!) : listedOrg(p.ticker ?? '');
  const companyId = listing ? companyActor(p).id : p.companyId;
  const before = holdingOf(companyId);
  const after = Math.min(1, ownedBefore(p) + share);
  const total = p.ticker ? knownFacts(p.ticker)?.sharesOutstanding : undefined;
  setHolding({
    ...before,
    companyId,
    name: p.name,
    domain: listing?.domain ?? org?.domain ?? p.domain,
    ticker: p.ticker,
    share: p.buyer ? (before?.share ?? 0) : after,
    ...(p.buyer && { parent: { ...p.buyer, share: after } }),
    ...(total && !p.buyer && { shares: Math.round(after * total) }),
    costCents: (before?.costCents ?? 0) + own,
    since: before?.since ?? at,
    control: before?.control || after > 0.5,
    agreementId: p.contractId,
    ...(listing && {
      business: {
        description: listing.description,
        sector: listing.type,
        foundedYear: listing.foundedYear,
        revenueCents: Math.round(listing.truth.revenueCents / 12),
        profitCents: Math.round(listing.truth.profitCents / 12),
        growth: listing.growth,
        customers: listing.customers,
        staff: listing.team,
        techStack: listing.techStack,
        problems: p.findings.map(({ title, detail }) => `${title}. ${detail}`),
        handoverUntil: at + 30 * DAY,
        founderId: listing.founder.id
      }
    })
  });
  change(
    id,
    (d) => {
      d.stage = 'owned';
      d.messages.push({
        id: newId('msg'),
        at,
        from: 'note',
        text: `Closed. ${buyerName(p)} owns ${percent(after)} of ${p.name}.`
      });
    },
    `Closed: ${usd(price)} paid`,
    at
  );
  if (listing) setListing(listing.id, (l) => void (l.status = 'sold'));
  for (const f of p.finance) if (f.status === 'funded' && f.kind === 'loan') startLoan(p, f, at);
  watchTerms(p);
  noteAbout(
    p.companyId,
    `The player closed the purchase of ${percent(p.share)} of ${p.name} for ${usd(price)}.`,
    6,
    15
  );
  if (p.ticker) disclose({ companyId, name: p.name, before: before?.share ?? 0, after });
  publishHeadline({
    title:
      after > 0.5
        ? `${buyerName(p)} completes purchase of ${p.name}`
        : `${buyerName(p)} takes a ${percent(after)} stake in ${p.name}`,
    facts: `${buyerName(p)} paid ${usd(price)} for ${percent(p.share)} of ${p.name}${p.domain ? ` (${p.domain})` : ''} and now owns ${percent(after)}.${partners.length ? ` Partners: ${partners.map((f) => `${f.name} with ${f.percent}%`).join(', ')}.` : ''}${after > 0.5 ? ' The new owner decides about the company from now on.' : ''}`,
    kind: 'milestone',
    about: 'player',
    actorId: companyId,
    importance: importanceOf(price),
    url: p.domain ? `https://${p.domain}` : undefined,
    tags: ['takeover', 'market'],
    at
  });
  if (importanceOf(price) > 0.15)
    tryService('agency')?.stir({
      actorIds: [companyId, ...p.rivals.map(({ actorId }) => actorId)].filter((x) => getActor(x)),
      about: `${buyerName(p)} now owns ${percent(after)} of ${p.name} and ${after > 0.5 ? 'controls it' : 'is a shareholder'}. Price: ${usd(price)}.`
    });
}

/** An invented business gets a public identity of its own once somebody owns it. */
function companyActor(p: Pursuit) {
  const listing = listingOf(p)!;
  return rememberActor({
    id: `org:${listing.domain}`,
    kind: 'org',
    name: listing.name,
    real: false,
    simulatable: true,
    handles: { email: listing.domain },
    website: `https://${listing.domain}`,
    headline: listing.headline,
    bio: listing.description,
    location: listing.country,
    interests: [listing.type, ...listing.techStack.slice(0, 3)],
    voice: 'a small company that answers personally',
    traits: {
      warmth: 0.6,
      skepticism: 0.4,
      humor: 0.3,
      generosity: 0.4,
      techSavvy: 0.7,
      temper: 0.3,
      activity: 0.6
    },
    reach: listing.customers,
    relation: { sentiment: 10, familiarity: 30, notes: [] }
  });
}

/* ------------------------------------------------------ tender offers --------------------------------------------- */

export const TENDER_DAYS = 20;

/** An offer straight to the shareholders. The board may hate it; the law wants the money to be there first. */
export function launchTender(input: {
  companyId: Id;
  share: number;
  perShare: number;
  /** The company the player buys for. */
  buyerId?: Id;
}): { ok: true; id: Id; waits?: boolean } | { ok: false; message: string } {
  const { companyId, share, perShare, buyerId } = input;
  const buyer = roleIn(buyerId);
  const actor = listedActor(companyId);
  const org = actor && orgOf(actor);
  const ticker = actor && tickerOf(actor);
  const shares = ticker && knownFacts(ticker)?.sharesOutstanding;
  const quote = ticker && quoteNow(ticker);
  if (!ticker || !shares || !quote)
    return { ok: false, message: 'Only shares of a listed company can be tendered for.' };
  const cost = Math.round(shares * share * perShare * 100);
  const cash = purse({ buyer: buyer ?? undefined });
  if (cash < cost)
    return {
      ok: false,
      message: `The offer costs up to ${big(cost)}. The money has to be there before it is published, and ${buyer?.name ?? 'you'} ${buyer ? 'has' : 'have'} ${big(cash)}.`
    };
  const at = now();
  const p = startPursuit({ companyId, share, buyerId, bidCents: cost, name: org?.name ?? actor.name });
  // What is published binds. Above what the head may decide alone the board comes first, also here.
  if (boardNeeded(p, cost) && !boardAgreed(p, cost)) {
    change(p.id, (d) => {
      d.planned = { perShare, share };
      d.worthCents = Math.round(shares * quote.price * 100);
      if (d.board?.status !== 'waiting') delete d.board;
    });
    askOwnBoard(p.id);
    return { ok: true, id: p.id, waits: true };
  }
  change(
    p.id,
    (d) => {
      delete d.planned;
      d.share = share;
      d.stage = 'tender';
      d.known = true;
      d.worthCents = Math.round(shares * quote.price * 100);
      d.agreedCents = cost;
      d.tender = { perShare, endsAt: addBusinessDays(at, TENDER_DAYS) };
    },
    `Public offer: $${perShare.toFixed(2)} per share for ${percent(share)}`
  );
  const premium = perShare / quote.price - 1;
  publishHeadline({
    title: `${buyerName(p)} launches ${premium >= 0 ? `$${perShare.toFixed(2)}` : 'below-market'} tender offer for ${p.name}`,
    facts: `${buyerName(p)} offers holders of ${p.name} (${ticker}) $${perShare.toFixed(2)} in cash per share, ${Math.abs(premium * 100).toFixed(0)}% ${premium >= 0 ? 'above' : 'below'} the last price of $${quote.price.toFixed(2)}, for up to ${percent(share)} of the company. The offer runs for ${TENDER_DAYS} business days.${share > 0.5 ? ' It lapses if less than half of the shares are tendered.' : ''}`,
    kind: 'other',
    about: 'player',
    actorId: companyId,
    importance: importanceOf(cost),
    tags: ['takeover', 'market']
  });
  runTowards(
    { ...getPursuit(p.id)!, share: Math.max(share, 0.51) },
    Math.round(shares * Math.max(share, 0.51) * perShare * 100),
    at
  );
  schedule('market.board', { id: p.id }, { in: (2 + 5 * rng(p.id).next()) * DAY, key: `board:${p.id}` });
  schedule('market.tender', { id: p.id }, { at: addBusinessDays(at, TENDER_DAYS), key: `tender:${p.id}` });
  return { ok: true, id: p.id };
}

const Board = z.object({
  recommendation: z.enum(['for', 'against']),
  statement: z
    .string()
    .describe('letter to the shareholders, three to five sentences, in the voice of this company'),
  rival: z
    .object({ bidder: z.string(), perShareUsd: z.number() })
    .nullable()
    .describe('a friendlier bidder that really could and would pay more; almost always null')
});
const BOARD = `You are the board of a listed company whose shareholders just got a public offer nobody asked you about. Tell them whether to take it. Weigh the premium, who the bidder is, what they would do with the company, and your own plans. Boards call most first offers too low; they take a really good one. A friendlier bidder is rare.`;

async function boardSpeaks(id: Id, at: Ms): Promise<void> {
  const p = getPursuit(id);
  if (p?.stage !== 'tender' || !p.tender) return;
  const actor = getActor(p.companyId);
  const quote = quoteNow(p.ticker ?? '');
  const { recommendation, statement, rival } = await brain.json({
    task: 'market.board',
    lane: 'react',
    system: BOARD,
    prompt: [
      worldBrief(),
      `<company>\n${actor ? actorCard(actor) : p.name}\n</company>`,
      situationOf(p),
      `The offer: $${p.tender.perShare.toFixed(2)} per share. Without it the share would trade near $${quote?.realPrice.toFixed(2) ?? '?'}.`
    ].join('\n'),
    schema: Board
  });
  if (getPursuit(id)?.stage !== 'tender') return;
  const bidder = rival && findOrg(rival.bidder);
  const better =
    bidder && rival.perShareUsd > p.tender.perShare && rival.perShareUsd < p.tender.perShare * 1.4;
  change(
    id,
    (d) => {
      if (d.tender) Object.assign(d.tender, { board: recommendation, statement });
      if (better)
        d.rivals.push({
          actorId: orgActor(bidder).id,
          name: bidder.name,
          cents: Math.round((d.agreedCents! * rival.perShareUsd) / d.tender!.perShare),
          at
        });
    },
    `The board is ${recommendation} the offer${better ? `. ${bidder.name} bids $${rival.perShareUsd.toFixed(2)}` : ''}`,
    at
  );
  publishHeadline({
    title: `${p.name}'s board ${recommendation === 'for' ? 'backs' : 'rejects'} ${buyerName(p)}'s offer${better ? `, ${bidder.name} bids more` : ''}`,
    facts: statement,
    kind: 'other',
    about: 'player',
    actorId: p.companyId,
    importance: importanceOf(p.agreedCents ?? 0) * 0.8,
    tags: ['takeover', 'market'],
    at
  });
  tell(p, `The board is ${recommendation} your offer`, statement, at);
}

function endTender(id: Id, at: Ms): void {
  const p = getPursuit(id);
  const quote = quoteNow(p?.ticker ?? '');
  if (p?.stage !== 'tender' || !p.tender || !quote) return;
  const { perShare, board } = p.tender;
  const best = p.rivals.at(-1);
  const got = tendered({
    offer: perShare,
    price: quote.realPrice,
    board: board ?? 'silent',
    rival: best && (best.cents / (p.agreedCents ?? 1)) * perShare
  });
  const taken = Math.min(got, p.share);
  change(id, (d) => void (d.tender!.tendered = got), `${percent(got)} of all shares were tendered`, at);
  if ((p.share > 0.5 && taken + ownedBefore(p) <= 0.5) || taken < 0.0001)
    return over(id, `Only ${percent(got)} of the shares were tendered. The offer lapsed.`, at);
  const cents = Math.round(((p.agreedCents ?? 0) * taken) / p.share);
  const agreement = offerAgreement({
    kind: 'acquisition',
    title: `Tendered shares of ${p.name}`,
    counterpartyId: p.companyId,
    counterpartyName: `Holders of ${p.name}`,
    owner: 'market',
    ref: id,
    companyId: p.buyer?.companyId,
    sentBy: 'player',
    text: `# Tender Offer\n\nHolders of ${p.name} tendered ${percent(got)} of all shares. ${buyerName(p)} accepted ${percent(taken)} for **${usd(cents)}** at $${perShare.toFixed(2)} per share. The price is due when the approvals needed are in.`,
    obligations: [
      {
        by: 'player',
        text: `Pay ${usd(cents)} for the tendered shares`,
        check: { kind: 'payment', amountCents: cents }
      }
    ],
    penaltyCents: Math.round(cents * 0.04),
    at
  });
  change(
    id,
    (d) => {
      d.share = taken;
      d.agreedCents = cents;
      d.contractId = agreement.id;
    },
    undefined,
    at
  );
  signAgreement(agreement.id, playerName(), at);
}

/* --------------------------------------------------- agreements ------------------------------------------------- */

/** Who is still asked when the holders have answered themselves. */
const FOR_TENDER = new Set<ApprovalKind>(['own', 'competition', 'investment']);

function onAgreement(at: Ms, id: Id, agreementId: Id, event: string): void {
  const p = getPursuit(id);
  if (!p) return;
  if (agreementId === p.ndaId) {
    if (event === 'signed') {
      change(id, (d) => void (d.silence = 0), 'Confidentiality agreement signed', at);
      addLine(id, { from: 'note', text: `${playerName()} signed the confidentiality agreement.`, at });
      checkLater(id);
      const listing = listingOf(p);
      if (listing && listing.access !== 'granted') openBooks(p, listing);
      nudge(id, 'The buyer signed the confidentiality agreement.', { in: 6 * HOUR });
    }
    if (event === 'declined')
      nudge(id, 'The buyer refused to sign the confidentiality agreement.', { in: 6 * HOUR });
    return;
  }
  if (agreementId === p.letterId) {
    if (event === 'signed') startDiligence(p, at);
    else if ((event === 'declined' || event === 'expired') && p.stage === 'letter') {
      change(
        id,
        (d) => {
          d.stage = 'talks';
          delete d.agreedCents;
        },
        event === 'declined' ? 'Letter of intent declined' : 'Letter of intent ran out unsigned',
        at
      );
      nudge(
        id,
        event === 'declined'
          ? 'The buyer declined to sign the letter of intent they had agreed to.'
          : 'The buyer let the letter of intent expire without a word.',
        { in: DAY }
      );
    } else if (event === 'completed' && p.stage === 'diligence')
      nudge(id, 'The exclusive period ended and there is still no purchase agreement.', { in: 6 * HOUR });
    return;
  }
  if (agreementId !== p.contractId) return;
  if (event === 'signed') {
    if (p.tender) {
      const needed = requirements({ ...factsOf(p), listed: true }).filter(({ kind }) => FOR_TENDER.has(kind));
      if (!needed.length) return readyToClose(p, at);
    }
    startApprovals(p, at);
    // Holders have answered a tender offer by tendering, and nobody asked the board.
    if (p.tender) {
      change(id, (d) => void (d.approvals = d.approvals.filter(({ kind }) => FOR_TENDER.has(kind))));
      settled(id, at);
    }
  } else if (event === 'met') complete(id, at);
  else if (event === 'declined' || event === 'expired') {
    change(
      id,
      (d) => void (d.stage = 'diligence'),
      event === 'declined' ? 'Purchase agreement declined' : 'Purchase agreement ran out unsigned',
      at
    );
    nudge(id, `The buyer ${event === 'declined' ? 'declined' : 'did not sign'} the purchase agreement.`, {
      in: DAY
    });
  } else if (event === 'breached') {
    publishHeadline({
      title: `${buyerName(p)} fails to pay for ${p.name}`,
      facts: `The purchase of ${percent(p.share)} of ${p.name} for ${usd(p.agreedCents ?? 0)} collapsed because the money did not arrive. A termination fee is due.`,
      kind: 'controversy',
      about: 'player',
      actorId: p.companyId,
      importance: importanceOf(p.agreedCents ?? 0),
      tags: ['takeover', 'market'],
      at
    });
    over(id, 'The price was not paid in time.', at);
  }
}

/* -------------------------------------------------------- start -------------------------------------------------- */

const withBrain =
  <T>(work: (payload: T, at: Ms) => Promise<void>, wait: Ms = 30 * 60_000) =>
  async (payload: T, task: { at: Ms }): Promise<{ retryIn: Ms } | void> => {
    try {
      await work(payload, task.at);
    } catch (error) {
      if (error instanceof BrainError) return { retryIn: wait };
      throw error;
    }
  };

async function endDiligence(id: Id): Promise<void> {
  const p = getPursuit(id);
  if (p?.stage !== 'diligence') return;
  if (!p.findings.length) await investigate(id);
  tell(
    p,
    'Due diligence is finished',
    `The documents of ${p.name} have been read. You can ask for the purchase agreement, propose another price because of the findings, or walk away.`
  );
  checkLater(id, 8 * DAY);
}

function check(id: Id): void {
  const p = getPursuit(id);
  if (!p || !isRunning(p) || ['approvals', 'closing', 'tender', 'letter', 'signing'].includes(p.stage))
    return;
  if (p.stage === 'diligence' && (p.diligenceEndsAt ?? 0) > now()) return;
  // They have said that they will bring something: until then nobody waits for the buyer.
  if (p.owes) return checkLater(id, Math.max(0, p.owes.by - now()) + 4 * DAY);
  if (p.board?.status === 'waiting') return checkLater(id);
  const last = p.messages.findLast(({ from }) => from !== 'note');
  if (last?.from === 'player') return checkLater(id);
  // Four quiet days count from the last word, whoever set this clock.
  const quiet = now() - (last?.at ?? 0);
  if (last && quiet < 4 * DAY - HOUR) return checkLater(id, 4 * DAY - quiet);
  if (p.silence >= 2) {
    noteAbout(p.companyId, `The player asked about buying ${p.name}, then stopped answering.`, -5);
    return over(id, `${p.name} stopped waiting for an answer.`);
  }
  // Once they are made to say it. After that a buyer who stays away is one who stays away.
  if (ownersTurn(p) && !p.askCents && !p.silence) {
    change(id, (d) => void d.silence++);
    nudge(
      id,
      'The buyer has given all that was asked for and waits for the owners, who have met by now. Write what they say to the price: yes, no, or the price they want instead, with their reason.',
      { in: 0 }
    );
    return checkLater(id);
  }
  change(id, (d) => void d.silence++);
  nudge(
    id,
    'The buyer has not written for days. Ask what is going on, offer something, set a deadline or tell them that you have moved on, as you see fit.',
    { in: 0 }
  );
  checkLater(id, 6 * DAY);
}

export const startSteps = (): Unsubscribe[] => [
  bus.on('holding.changed', ({ holding }) => {
    if (holding.control) return;
    // Whoever does not run a company any more does not buy for it either.
    for (const p of Object.values(deals.get().items))
      if (p.buyer?.companyId === holding.companyId && isRunning(p))
        over(p.id, `${playerName()} no longer runs ${p.buyer.name}`);
  }),
  bus.on('agreement.changed', ({ agreement, event }) => {
    if (agreement.owner === 'market' && agreement.ref)
      onAgreement(agreement.log.at(-1)?.at ?? now(), agreement.ref, agreement.id, event);
  }),
  onTask(
    'market.worth',
    withBrain<{ id: Id }>(({ id }) => learnWorth(id))
  ),
  onTask(
    'market.findings',
    withBrain<{ id: Id }>(({ id }) => investigate(id), 3 * HOUR)
  ),
  onTask(
    'market.diligence',
    withBrain<{ id: Id }>(({ id }) => endDiligence(id), 3 * HOUR)
  ),
  onTask(
    'market.approval',
    withBrain<{ id: Id; approvalId: Id }>(({ id, approvalId }, at) => decide(id, approvalId, at), 6 * HOUR)
  ),
  onTask(
    'market.board',
    withBrain<{ id: Id }>(({ id }, at) => boardSpeaks(id, at), 6 * HOUR)
  ),
  onTask(
    'market.ownBoard',
    withBrain<{ id: Id }>(({ id }, at) => ownBoardDecides(id, at), 3 * HOUR)
  ),
  onTask('market.tender', ({ id }, task) => endTender(id, task.at)),
  onTask('market.check', ({ id }) => check(id)),
  onTask('market.repay', ({ agreementId, obligationId }, task) => repay(agreementId, obligationId, task.at))
];
