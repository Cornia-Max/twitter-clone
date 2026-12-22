import { clock, DAY } from '@/kernel/clock';
import { liquidCents, usd } from '@/world/money';
import { playerName } from '@/world/player';
import { listings } from './listings';
import { ownedBefore, percent } from './state';
import type { Pursuit } from './state';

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

/** What the seller knows about this deal: for conversations and for every decision they take. */
export function situationOf(p: Pursuit): string {
  const listing = p.listingId ? listings.get().items[p.listingId] : undefined;
  const cash = p.agreedCents ?? p.bidCents;
  const funds =
    p.funds === 'shown'
      ? `Proof of funds shown: ${usd(liquidCents(), { compact: true })} in cash${accepted(p) ? `, ${usd(accepted(p), { compact: true })} promised by backers` : ''}.`
      : p.funds === 'asked'
        ? 'They asked for proof of funds and have not got it.'
        : 'Nobody has seen proof that the buyer has the money.';
  return [
    `<deal>`,
    `${playerName()} wants to buy ${percent(p.share)} of ${p.name}${ownedBefore(p) ? ` and owns ${percent(ownedBefore(p))} already` : ''}.`,
    STAGE[p.stage],
    listing
      ? `This is a small business that the person answering founded and put on sale. ${listing.founder.role}. Listing: ${listing.description} They ask ${usd(listing.askCents)}, claim ${usd(listing.revenueCents)} revenue and ${usd(listing.profitCents)} profit in twelve months, ${listing.customers} customers. Reason to sell: ${listing.reason}
Only they know: real recurring revenue ${usd(listing.truth.revenueCents)}, profit ${usd(listing.truth.profitCents)}; ${listing.truth.problems.join('; ') || 'nothing is hidden'}. The least they would take: ${usd(listing.truth.floorCents)}. They ${listing.truth.honesty > 0.6 ? 'answer straight questions honestly' : listing.truth.honesty > 0.35 ? 'dodge awkward questions, and admit things only when asked precisely' : 'talk around problems and get irritated by precise questions'}.
The buyer ${listing.access === 'granted' ? 'has access to name and numbers' : listing.access === 'requested' ? 'asked for access to the private details; decide who gets it' : 'sees only the public listing'}.`
      : [
          p.worthCents &&
            `All of it is worth about ${usd(p.worthCents, { compact: true })}. ${p.basis ?? ''}`,
          p.controller && `Who decides about a sale: ${p.controller}.`,
          `The person answering handles such letters for the company. Most approaches are not serious; the owners have their own plans. They are free to ignore it, laugh, refuse for good, ask who is behind it and for proof of funds, name their price, talk, play bidders against each other or let the press know.`
        ]
          .filter(Boolean)
          .join('\n'),
    p.bidCents && `Latest bid for this part: ${usd(p.bidCents)}.`,
    p.askCents && `They asked for ${usd(p.askCents)}.`,
    p.agreedCents && `Agreed price: ${usd(p.agreedCents)}.`,
    funds,
    cash && p.funds === 'shown' && liquidCents() + accepted(p) < cash && 'That is less than the price.',
    ...p.rivals.map(
      ({ name, cents, at }) => `Another bidder: ${name}, ${usd(cents)} for the same part, since ${day(at)}.`
    ),
    p.exclusiveUntil &&
      p.exclusiveUntil > clock.now() &&
      `Exclusive talks with this buyer until ${day(p.exclusiveUntil)}.`,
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

export const accepted = (p: Pursuit): number =>
  p.finance.reduce((sum, f) => (f.status === 'accepted' ? sum + f.cents : sum), 0);
