import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { clock, DAY } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { getActor } from '@/world/actors';
import { offerAgreement } from '@/world/agreements';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { listings } from './listings';
import { breakFee, requirements } from './rules';
import { change, factsOf, getPursuit, isRunning, percent } from './state';
import { officeOf } from './talk';
import type { Pursuit } from './state';
import type { Id, Unsubscribe } from '@/contracts/common';

/** The documents of a deal. Prices, dates and duties come from the state; special terms from what was really said. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'market.paper': { id: Id; kind: 'letter' | 'contract' };
  }
}

const Terms = z.object({
  terms: z
    .array(z.string())
    .describe(
      '0 to 6 special terms, each one plain sentence for the contract; empty when nothing special was agreed'
    )
});

const SYSTEM = `You are the lawyer who writes down what two sides of a company sale agreed on beyond price and dates: who stays and how long, what happens to staff, name, product or data, what the seller must fix first, what has to stay secret.
Use only what both sides clearly said in the conversation. Never add usual clauses, never decide an open point, leave out price, percentages and deadlines.`;

async function specialTerms(p: Pursuit): Promise<string[]> {
  if (p.messages.length < 3 || !brainAvailable('react')) return [];
  try {
    const { terms } = await brain.json({
      task: 'market.terms',
      lane: 'react',
      system: SYSTEM,
      prompt: `<conversation>\n${p.messages
        .slice(-24)
        .map(
          ({ from, text }) => `${from === 'player' ? 'Buyer' : from === 'them' ? 'Seller' : 'Event'}: ${text}`
        )
        .join('\n')
        .slice(-9000)}\n</conversation>\nBuyer: ${playerName()}. Company: ${p.name}.`,
      schema: Terms
    });
    return terms
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 6);
  } catch (error) {
    // The document still says what binds; only the extras are missing.
    if (error instanceof BrainError) return [];
    throw error;
  }
}

const date = (at: number): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' });
const list = (items: string[]): string => items.map((item, i) => `${i + 1}. ${item}`).join('\n');
const sellerOf = (p: Pursuit): string =>
  p.listingId ? (getActor(p.companyId)?.name ?? p.name) : `the holders of ${p.name}`;

export function letterText(p: Pursuit, terms: string[], days: number): string {
  return `# Letter of Intent

**Buyer:** ${playerName()}
**Seller:** ${sellerOf(p)}
**Company:** ${p.name}
**Date:** ${date(clock.now())}

The buyer intends to acquire ${percent(p.share)} of ${p.name} for **${usd(p.agreedCents ?? 0)}**, in cash at closing.

## Not binding

This letter states what both sides intend. It does not oblige anyone to buy or sell. Only the next two sections bind.

## Exclusivity

For ${days} days after signature the seller will not negotiate a sale with anyone else.

## Confidentiality

Both sides keep the talks, the documents and the price to themselves.

## Due diligence

The buyer gets access to the books, contracts, code and staff records, and may ask questions. Findings can lead to a new price or to nothing at all.

## Approvals

${conditionsText(p)}${terms.length ? `\n\n## Also agreed\n\n${list(terms)}` : ''}`;
}

const conditionsText = (p: Pursuit): string => {
  const needed = requirements(factsOf(p));
  return needed.length
    ? `The purchase can only close after approval by:\n\n${list(needed.map(({ body, why }) => `${body}: ${why}.`))}`
    : 'The purchase needs no approval by third parties.';
};

export function contractText(p: Pursuit, terms: string[]): string {
  const price = p.agreedCents ?? 0;
  return `# ${p.share > 0.5 ? 'Purchase Agreement' : 'Share Purchase Agreement'}

**Buyer:** ${playerName()}
**Seller:** ${sellerOf(p)}
**Company:** ${p.name}

## 1. Sale

The seller sells and the buyer buys ${percent(p.share)} of ${p.name}${p.listingId ? ', with its domain, code, customer contracts, accounts and name' : ''}.

## 2. Price

**${usd(price)}**, paid in one sum at closing by wire.${p.listingId ? ' The money is held in escrow until everything has been handed over.' : ''}

## 3. Conditions

${conditionsText(p)}

If an approval is refused for good, this agreement ends and neither side owes the other anything.

## 4. Closing

The price is due five days after the last condition is met${requirements(factsOf(p)).length ? '' : ', counted from signature'}. Ownership passes when it has arrived.

## 5. If the buyer does not pay

The buyer owes a termination fee of **${usd(breakFee(price))}**.

## 6. What the seller vouches for

${p.findings.length ? `The following was found in due diligence and is known to the buyer:\n\n${list(p.findings.map(({ title, detail }) => `${title}. ${detail}`))}\n\nThe seller vouches that nothing else of weight is missing from the documents.` : 'The seller vouches that the documents shown are complete and correct.'}${terms.length ? `\n\n## 7. Special terms\n\n${list(terms)}` : ''}`;
}

export const EXCLUSIVE_DAYS = 45;

async function draw(id: Id, kind: 'letter' | 'contract'): Promise<void> {
  const p = getPursuit(id);
  if (!p?.agreedCents || !isRunning(p)) return;
  const terms = await specialTerms(p);
  const price = p.agreedCents;
  const office = officeOf(p);
  const small = !!p.listingId;
  const common = {
    counterpartyId: p.companyId,
    counterpartyName: small ? (office?.name ?? p.name) : p.name,
    counterpartyEmail: office?.email,
    owner: 'market',
    ref: id
  };
  if (kind === 'letter') {
    const days = small ? 21 : EXCLUSIVE_DAYS;
    const agreement = offerAgreement({
      ...common,
      kind: 'other',
      title: `Letter of intent: ${p.name}`,
      text: letterText(p, terms, days),
      obligations: [
        {
          by: 'counterparty',
          text: `Do not negotiate a sale of ${p.name} with anyone else`,
          check: { kind: 'exclusivity', what: 'talks with other buyers' }
        }
      ],
      expiresAt: clock.now() + 6 * DAY,
      termMs: days * DAY,
      confidential: true,
      previousId: p.letterId
    });
    change(
      id,
      (d) => {
        d.stage = 'letter';
        d.letterId = agreement.id;
      },
      `Letter of intent sent: ${usd(price)} for ${percent(p.share)}`
    );
    return;
  }
  const direct = !requirements(factsOf(p)).length;
  const agreement = offerAgreement({
    ...common,
    kind: 'acquisition',
    title: `${p.share > 0.5 ? 'Purchase agreement' : 'Share purchase agreement'}: ${p.name}`,
    text: contractText(p, terms),
    obligations: [
      {
        by: 'player',
        text: `Pay ${usd(price)} for ${percent(p.share)} of ${p.name}`,
        check: { kind: 'payment', amountCents: price },
        ...(direct && { dueInMs: 5 * DAY })
      }
    ],
    penaltyCents: breakFee(price),
    expiresAt: clock.now() + 10 * DAY,
    previousId: p.contractId
  });
  change(
    id,
    (d) => {
      d.stage = 'signing';
      d.contractId = agreement.id;
    },
    'Purchase agreement sent for signature'
  );
}

export const drawUp = (id: Id, kind: 'letter' | 'contract', after = 3 * 3_600_000): void =>
  void schedule('market.paper', { id, kind }, { in: after, key: `paper:${id}:${kind}` });

export function confidentiality(p: Pursuit): void {
  const office = officeOf(p);
  const agreement = offerAgreement({
    kind: 'nda',
    title: `Confidentiality agreement: ${p.name}`,
    counterpartyId: p.companyId,
    counterpartyName: p.name,
    counterpartyEmail: office?.email,
    owner: 'market',
    ref: p.id,
    confidential: true,
    text: `# Confidentiality Agreement\n\n**Between** ${p.name} **and** ${playerName()}\n\n${p.name} is willing to talk about a possible sale of ${percent(p.share)} of the company. Before it shows any documents, both sides agree:\n\n1. Everything that is not public stays between them and their advisers. That includes the fact that they talk.\n2. Documents may only be used to judge the purchase.\n3. The buyer will not approach staff, customers or lenders of ${p.name} without its consent.\n4. For twelve months the buyer will not make an offer to its holders behind the company's back.\n\nWhoever breaks this owes the other side ${usd(ndaPenalty(p))}.`,
    obligations: [
      {
        by: 'player',
        text: `Do not talk about the possible purchase of ${p.name}`,
        check: { kind: 'exclusivity', what: `making the talks with ${p.name} public` }
      }
    ],
    penaltyCents: ndaPenalty(p),
    termMs: 365 * DAY,
    expiresAt: clock.now() + 10 * DAY
  });
  change(p.id, (d) => void (d.ndaId = agreement.id), 'Confidentiality agreement sent');
}
const ndaPenalty = (p: Pursuit): number =>
  Math.round(Math.min(500_000_000, Math.max(500_000, (p.worthCents ?? 0) * p.share * 0.001)));

export const listingOf = (p: Pursuit | undefined) =>
  p?.listingId ? listings.get().items[p.listingId] : undefined;

export const startPapers = (): Unsubscribe[] => [onTask('market.paper', ({ id, kind }) => draw(id, kind))];
