import { clock, DAY } from '@/kernel/clock';
import { getActor } from '@/world/actors';
import { belongingTo, holdings } from '@/world/holdings';
import { roleLine } from '@/world/inname';
import { usd } from '@/world/money';
import { player, playerName } from '@/world/player';
import { getAgreement } from '@/world/agreements';
import { connectsPayments } from './books';
import { boardAgreed, boardNeeded, buyerName, buyerPerson, buyerRole, purse } from './buyer';
import { floorCents } from './rules';
import { listings } from './listings';
import { ownedBefore, percent, refusedBefore } from './state';
import { publicFacts } from './worth';
import type { Pursuit } from './state';
import type { Cents, Id } from '@/contracts/common';

const day = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });

const STAGE: Record<Pursuit['stage'], string> = {
  opening: 'They have only been asked. Nothing was agreed, not even that they talk.',
  talks: 'They are talking. Nothing binds anybody.',
  letter: 'A letter of intent is out for signature.',
  diligence: 'The letter of intent is signed. The buyer goes through the books.',
  signing: 'The purchase agreement is out for signature.',
  approvals: 'The purchase agreement is signed. Approvals are pending.',
  tender: 'The buyer made a public offer straight to the shareholders.',
  closing: 'Everything is approved. The money is due.',
  owned: 'The deal is closed. The buyer owns it.',
  over: 'The talks are over.'
};

/** The least they can take for this part, whatever is said. What the buyer found, the next one would find as well. */
export function floorOf(p: Pursuit): Cents | null {
  const listing = p.listingId ? listings.get().items[p.listingId] : undefined;
  if (!listing && !p.worthCents) return null;
  const known = p.findings.reduce((sum, { costCents }) => sum + costCents, 0);
  const least = listing
    ? listing.truth.floorCents * p.share
    : floorCents({ worthCents: p.worthCents ?? 0, share: p.share, listed: !!p.ticker });
  return Math.max(0, Math.round(least - known * p.share));
}

/** Nothing is missing any more on the buyer's side, and the price is open: only the owners can go on from here. */
export const ownersTurn = (p: Pursuit): boolean =>
  p.funds === 'shown' &&
  !!p.ndaId &&
  getAgreement(p.ndaId)?.status === 'signed' &&
  !!p.bidCents &&
  !p.agreedCents &&
  (!boardNeeded(p, p.bidCents) || boardAgreed(p, p.bidCents));

/** The last thing they read before they write. A small model takes up what it has said itself, also when that has long been settled. */
export const onFile = (p: Pursuit): string | undefined =>
  ownersTurn(p)
    ? `On file in the deal room, checked and complete: the signed confidentiality agreement, the bank's letter${boardNeeded(p, p.bidCents!) ? `, the written yes of the buyer's board` : ''} and one valid bid, ${usd(p.bidCents!)}. Whatever was asked for earlier in this conversation is here or no longer needed.${p.askCents ? '' : ' Open is only what the owners say to the price.'}`
    : undefined;

/** What the seller sees of the buyer's own board. How far its yes goes beyond the bid is the buyer's secret. */
function boardLine(p: Pursuit): string | undefined {
  const { board } = p;
  const cents = p.agreedCents ?? p.bidCents ?? board?.cents;
  if (!board && p.buyer && cents && !boardNeeded(p, cents))
    return `${usd(cents)} is within what the head of ${p.buyer.name} may sign alone: no board has to agree, whatever was said before.`;
  if (!board || !cents) return undefined;
  if (board.status === 'waiting')
    return `The buyer's own board was asked about ${usd(board.cents)} and decides by ${day(board.dueAt)}.`;
  return boardAgreed(p, cents)
    ? `The buyer's own board has agreed in writing to ${usd(cents)}. The resolution is in the deal room, signed and seen by both sides: it is the confirmation of the board, whatever was asked for before, and nobody has to ask for it again.`
    : `The buyer's own board has decided and does not cover ${usd(cents)}: for that price the buyer has to ask it again, or offer less.`;
}

/** Who writes for a company that has not put itself on sale. A founder with a listing is described there. */
export const deskOf = (p: Pursuit): string | undefined =>
  p.listingId
    ? undefined
    : `The person answering is one of the few who handle offers for ${p.name} itself, and talked with the owners before writing: what stands in this mail is what the owners want. They know what the company is worth to them, and a serious buyer costs them time as well. Support, sales and the other mailboxes are other desks; what those wrote was their answer, not the owners'. Most approaches are not serious; the owners have their own plans. They are free to ignore it, laugh, refuse for good, ask who is behind it and for proof of funds, name their price, talk, play bidders against each other or let the press know.`;

/** What the seller knows about this deal: for conversations and for every decision they take. */
export function situationOf(p: Pursuit): string {
  const listing = p.listingId ? listings.get().items[p.listingId] : undefined;
  const cash = p.agreedCents ?? p.bidCents;
  const refused = refusedBefore(p);
  const role = buyerRole(p);
  const nda = p.ndaId ? getAgreement(p.ndaId) : undefined;
  const funds =
    p.funds === 'shown'
      ? `Proof of funds shown: the letter came from the buyer's bank straight to the deal room, whose desk checked it with the bank. Account holder ${buyerName(p)}, ${usd(purse(p), { compact: true })} in cash${cash && purse(p) >= cash ? ', which covers the whole price' : ''}${accepted(p) ? `, ${usd(accepted(p), { compact: true })} promised by backers` : ''}.`
      : p.funds === 'asked'
        ? 'They asked for proof of funds and have not got it.'
        : 'Nobody has seen proof that the buyer has the money.';
  return [
    `<deal>`,
    role && `${roleLine(role)} ${p.buyer!.name} would own ${p.name} and pays from its own books.`,
    `${buyerPerson(p)} wants to buy ${percent(p.share)} of ${p.name}${ownedBefore(p) ? ` and owns ${percent(ownedBefore(p))} already` : ''}.`,
    STAGE[p.stage],
    (p.stage === 'opening' || p.stage === 'talks') &&
      `${buyerName(p)} buys and ${p.name} is what is bought: the seller asks a price and gives access to the books, the buyer bids and pays. Books and audited accounts in this deal are always those of ${p.name}; the buyer hands in none. There is no term sheet or draft that either side has to send: as soon as the owners settle on a price with the buyer, the lawyers of the deal room write the letter of intent and both get it to sign.`,
    p.owes &&
      `The seller's side has promised to bring this by ${day(p.owes.by)}: "${p.owes.text}" Until it is there the buyer has nothing to answer, and their silence means nothing.`,
    refused?.ended && `The last attempt ended on ${day(refused.ended.at)}: ${refused.ended.reason}`,
    listing
      ? `This is a small business that the person answering founded and put on sale. ${listing.founder.role}. Listing: ${listing.description} They ask ${usd(listing.askCents)}, claim ${usd(listing.revenueCents)} revenue and ${usd(listing.profitCents)} profit in twelve months, ${listing.customers} customers. Reason to sell: ${listing.reason}
Only they know: real recurring revenue ${usd(listing.truth.revenueCents)}, profit ${usd(listing.truth.profitCents)}; ${listing.truth.problems.join('; ') || 'nothing is hidden'}. Below ${usd(floorOf(p) ?? 0)} they would rather keep it; whoever hears that number pays that number, so it stays in their head. They ${listing.truth.honesty > 0.6 ? 'answer straight questions honestly' : listing.truth.honesty > 0.35 ? 'dodge awkward questions, and admit things only when asked precisely' : 'talk around problems and get irritated by precise questions'}.
The buyer ${listing.access === 'granted' ? `sees the name, the website and the monthly accounts in the deal room${connectsPayments(listing) || p.letterId ? ', next to what the payment provider really received' : '; not yet what the payment provider received, that opens with a signed letter of intent'}` : listing.access === 'requested' ? 'asked for access to the private details; decide who gets it' : 'sees only the public listing'}.`
      : [
          p.worthCents &&
            `All of it is worth about ${usd(p.worthCents, { compact: true })}. ${p.basis ?? ''}`,
          p.controller && `Who decides about a sale: ${p.controller.replace(/\.$/, '')}.`
        ]
          .filter(Boolean)
          .join('\n'),
    p.bidCents &&
      `Bid for this part as the deal room shows it: ${usd(p.bidCents)}. It has taken the place of every number the buyer named before.`,
    p.askCents && `They asked for ${usd(p.askCents)}.`,
    p.agreedCents && `Agreed price: ${usd(p.agreedCents)}.`,
    funds,
    boardLine(p),
    nda &&
      `The confidentiality agreement was sent on ${day(nda.offeredAt)}, ${nda.status === 'signed' ? 'and the buyer has signed it' : nda.status === 'declined' ? 'and the buyer refused to sign it' : nda.status === 'expired' ? 'and ran out unsigned after ten days. The buyer can get a new copy in the deal room at any time' : 'and is not signed yet'}.`,
    ownersTurn(p) &&
      'The buyer has given everything that can be asked for at this point. What is open is the price: the owners take the bid, say what they want instead, or do not sell.',
    p.agreedCents &&
      'The money goes through escrow from the deal room when the deal closes, never straight to somebody.',
    cash && p.funds === 'shown' && purse(p) + accepted(p) < cash && 'That is less than the price.',
    ...p.rivals.map(
      ({ name, cents, at }) => `Another bidder: ${name}, ${usd(cents)} for the same part, since ${day(at)}.`
    ),
    p.stage !== 'approvals' &&
      p.exclusiveUntil &&
      p.exclusiveUntil > clock.now() &&
      `Exclusive talks with this buyer until ${day(p.exclusiveUntil)}.`,
    p.stage === 'approvals' &&
      p.findings.length &&
      'What the buyer found in the books is written into the agreement: they signed knowing it, and it is their risk now.',
    ...p.findings.map(({ title, detail }) => `Found in due diligence: ${title}. ${detail}`),
    ...p.approvals
      .filter(({ status }) => status !== 'waiting')
      .map(({ body, status, statement }) => `${body}: ${status}. ${statement ?? ''}`),
    p.known && 'The press has reported about it.',
    `Running for ${Math.max(0, Math.round((clock.now() - p.openedAt) / DAY))} days.`,
    `</deal>`
  ]
    .filter(Boolean)
    .join('\n');
}

/** What the buyer's own people find in the documents: they look at the company, not at the buyer. */
export async function booksOf(p: Pursuit): Promise<string> {
  const target = getActor(p.companyId);
  if (p.listingId || !target) return situationOf(p);
  return [
    '<company>',
    await publicFacts(target),
    p.worthCents && `Worth about ${usd(p.worthCents, { compact: true })}. ${p.basis ?? ''}`,
    `Agreed price for ${percent(p.share)}: ${usd(p.agreedCents ?? 0)}.`,
    '</company>'
  ]
    .filter(Boolean)
    .join('\n');
}

const about = (companyId: Id, text = getActor(companyId)?.headline): string => (text ? ` (${text})` : '');

/** What an authority gets to read: a notification with the facts of the market, not the talks between the two sides. */
export async function filingOf(p: Pursuit): Promise<string> {
  const target = getActor(p.companyId);
  const buyer = p.buyer && getActor(p.buyer.companyId);
  const own = Object.values(p.buyer ? {} : holdings.get().items).map(
    ({ companyId, name, share, business }) =>
      `${percent(share)} of ${name}${about(companyId, business?.description)}`
  );
  return [
    '<notification>',
    p.buyer
      ? `Buyer: ${p.buyer.name}, run by ${playerName()}. What it does and how large it is decides whether customers lose a choice:\n${buyer ? await publicFacts(buyer) : ''}\nIt owns besides: ${
          belongingTo(p.buyer.companyId)
            .map(({ name }) => name)
            .join(', ') || 'no other company'
        }.`
      : `Buyer: ${playerName()}, a private person, ${player.get().me?.home.country ?? ''}. Owns besides: ${own.join(', ') || 'no company'}.`,
    `Object: ${percent(p.share)} of ${p.name} for ${usd(p.agreedCents ?? 0)}, ${p.finance.some(({ status }) => status === 'accepted') ? 'partly with money of backers' : 'paid in cash'}.`,
    target && `What is publicly known about it:\n${await publicFacts(target)}`,
    'Contracts, staff and risks found in the books are settled between buyer and seller and are not before this body.',
    '</notification>'
  ]
    .filter(Boolean)
    .join('\n');
}

export const accepted = (p: Pursuit): number =>
  p.finance.reduce((sum, f) => (f.status === 'accepted' ? sum + f.cents : sum), 0);
