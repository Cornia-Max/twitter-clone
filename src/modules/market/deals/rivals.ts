import { z } from 'zod';
import { brain } from '@/brain';
import { clock, DAY } from '@/kernel/clock';
import { schedule } from '@/kernel/scheduler';
import { getActor, rememberActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { usd } from '@/world/money';
import { findOrg, orgActor } from '@/world/orgs';
import { persona } from '@/world/personas';
import { playerName } from '@/world/player';
import { change, getPursuit, percent } from './state';
import { nudge } from './talk';
import type { Actor } from '@/contracts/actors';
import type { Cents, Id } from '@/contracts/common';

const Interest = z.object({
  name: z
    .string()
    .describe(
      'the buyer: a company or fund that exists in this world, or a new one with a plain name of its own'
    ),
  about: z.string().describe('who they are and why they want it, in one sentence'),
  worthUsd: z.number().describe('what the part for sale is worth in their hands, in dollars'),
  against: z.string().describe('what speaks against it inside their house'),
  offerUsd: z
    .number()
    .describe(
      'the number in the letter they send for that part, between the bid that is out there and what it is worth to them; 0 when no letter goes out'
    )
});

const SHOP = `A company that somebody wants to buy has its banker call around, to hear who would pay more. You play the buyer to whom it is worth the most: a competitor, a neighbour in the trade, a fund, an heir with money, known or not known to anybody. You see it from inside their house: what it saves them, what they earn with it, what it costs them when somebody else gets it, how much cash is there today, what else they are busy with. They would like to win it without paying all it is worth to them, and they let it go when the bid that is out there already takes that away, or when they cannot pay or may not.`;

/** The seller asks around: somebody may pay more. What the owners want for it stays in the house. */
export async function shop(id: Id): Promise<void> {
  const p = getPursuit(id);
  if (!p || (p.stage !== 'talks' && p.stage !== 'opening')) return;
  const rival = p.rivals.at(-1);
  if (rival && rival.cents >= (p.bidCents ?? 0)) return;
  const { name, about, against, offerUsd } = await brain.json({
    task: 'market.shop',
    lane: 'ambient',
    system: SHOP,
    prompt: [
      worldBrief({ only: [], news: 5 }),
      '<company>',
      `${p.name}${p.domain ? ` (${p.domain})` : ''}. For sale: ${percent(p.share)}.`,
      getActor(p.companyId)?.bio,
      p.worthCents && `All of it is worth about ${usd(p.worthCents, { compact: true })}. ${p.basis ?? ''}`,
      p.bidCents
        ? `Somebody has bid ${usd(p.bidCents)} for this part.`
        : 'Somebody wants it and has not named a price yet.',
      rival &&
        `You are ${rival.name}: ${getActor(rival.actorId)?.bio ?? 'a buyer known in the trade'} You bid ${usd(rival.cents)} and were just told that it is no longer the highest. Write again, or let it go.`,
      '</company>'
    ]
      .filter(Boolean)
      .join('\n'),
    schema: Interest
  });
  const top = 2 * Math.max(p.worthCents ?? 0, p.bidCents ?? 0);
  const price = Math.round(offerUsd * 100);
  const higher = price > (p.bidCents ?? 0) && price < top;
  if (rival) {
    change(
      id,
      (d) => {
        if (higher) Object.assign(d.rivals.at(-1)!, { cents: price, at: clock.now() });
        else d.rivals.pop();
      },
      higher ? `${rival.name} bids ${usd(price)}` : `${rival.name} is out`
    );
    return nudge(
      id,
      higher
        ? `${rival.name} has raised to ${usd(price)}.`
        : `${rival.name} does not go higher and is out. ${against} ${playerName()} does not know that.`
    );
  }
  const bidder = higher ? buyer(name, about) : undefined;
  if (!bidder || bidder.id === p.companyId)
    return nudge(
      id,
      'They asked around and nobody else has made an offer so far. The player does not know that.',
      { sure: false }
    );
  change(
    id,
    (d) => void d.rivals.push({ actorId: bidder.id, name: bidder.name, cents: price, at: clock.now() }),
    'Another bidder appeared'
  );
  nudge(
    id,
    `${bidder.name} offers ${usd(price)} for the same part. ${about} They decide how much of that they tell ${playerName()}.`
  );
}

/** The player names a price. Whoever bid less hears of it and thinks again. */
export function bid(id: Id, cents: Cents): void {
  const rival = change(id, (d) => void (d.bidCents = cents), `You offered ${usd(cents)}`).rivals.at(-1);
  if (rival && rival.cents < cents) schedule('market.shop', { id }, { in: 1.5 * DAY, key: `shop:${id}` });
}

function buyer(name: string, about: string): Actor | undefined {
  const org = findOrg(name);
  if (org) return orgActor(org);
  const label = name.toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (!label) return undefined;
  const id = `org:bidder:${label}`;
  return (
    getActor(id) ??
    rememberActor({
      id,
      kind: 'org',
      name: name.trim(),
      real: false,
      simulatable: true,
      handles: {},
      headline: about,
      bio: about,
      interests: [],
      voice: 'a buyer that says little and means it',
      traits: persona(id).traits,
      reach: 1000,
      relation: { sentiment: 0, familiarity: 0, notes: [] }
    })
  );
}
