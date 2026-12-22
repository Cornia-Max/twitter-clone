import { z } from 'zod';
import { brain } from '@/brain';
import { clock, DAY } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { mirror } from '@/mirror';
import { getActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { usd } from '@/world/money';
import { orgOf } from '@/world/orgs';
import { companyFacts, marketCap, parentOf, tickerOf } from '../engine/register';
import type { Actor } from '@/contracts/actors';
import type { Cents, Id, Ms } from '@/contracts/common';

export interface Worth {
  cents: Cents;
  /** Where the number comes from, for people. */
  basis: string;
  /** Who has the last word about a sale. */
  controller: string;
  /** What the owners think about selling, in one sentence. */
  stance: string;
  at: Ms;
}

export const worths = createSlice('market_worths', () => ({ byId: {} as Record<Id, Worth> }), {
  compact: (s) => ({
    byId: Object.fromEntries(
      Object.entries(s.byId)
        .sort(([, a], [, b]) => b.at - a.at)
        .slice(0, 80)
    )
  })
});

const Estimate = z.object({
  valuationUsd: z
    .number()
    .describe('dollars for the whole company, as the last round or a serious buyer would value it'),
  basis: z
    .string()
    .describe(
      'one sentence: which round, revenue or comparable it rests on, with its date; say so when it is only an estimate'
    ),
  controller: z
    .string()
    .describe(
      'who signs when it is sold: their names or, when nobody published them, just what they are (founders, parent, fund, foundation, state). At most 12 words, nothing about sources'
    ),
  stance: z
    .string()
    .describe('one sentence: how those owners think about selling all or a part, from what is known')
});

const SYSTEM = `You value companies for a buyer. You have read up on one company and say what all of it is worth today in dollars, who really controls it and what they think about selling.
What somebody really paid counts: take the newest priced round or sale you read about and move it for what happened since. What the owners hope for, like the target of a planned listing or of talks that go on, belongs to their stance, not to the value. When nobody has paid a known price, use revenue and comparable companies. Stay with what is known; never invent a round. A company nobody has heard of with a handful of customers is worth thousands to a few million, not billions.
The buyer reads your sentences as an adviser's note about the company.`;

const FRESH = 21 * DAY;

export const isUnlisted = (actor: Actor): boolean => !tickerOf(actor);
export const knownWorth = (companyId: Id): Worth | undefined => worths.get().byId[companyId];

export async function publicFacts(actor: Actor): Promise<string> {
  const [dossier, wiki, search] = await Promise.all([
    tryService('agency')
      ?.dossier(actor.id)
      .catch(() => ''),
    actor.real ? mirror.wikiSummary(actor.name).catch(() => null) : null,
    actor.real
      ? mirror
          .webSearch(`${actor.name} valuation funding round owner ${new Date().getFullYear()}`)
          .catch(() => [])
      : []
  ]);
  return [
    `Company: ${actor.name}${actor.website ? ` (${actor.website})` : ''}${actor.real ? '' : ' (exists only in this world)'}`,
    actor.bio || actor.headline,
    `Audience: ${actor.reach.toLocaleString('en-US')}`,
    dossier,
    wiki?.extract,
    ...search.slice(0, 7).map(({ title, snippet }) => `- ${title}: ${snippet}`)
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 7000);
}

/** Null when nobody can tell right now: no quote, or nobody to ask. */
export async function worthOf(companyId: Id): Promise<Worth | null> {
  if (companyId.startsWith('stock:')) return listedWorth(companyId.slice(6));
  const actor = getActor(companyId);
  if (!actor) return null;
  const ticker = tickerOf(actor);
  if (ticker) return listedWorth(ticker);
  const known = knownWorth(companyId);
  if (known && clock.now() - known.at < FRESH) return known;
  const org = orgOf(actor);
  const parent = org && parentOf(org);
  const estimate = await brain.json({
    task: 'market.value',
    lane: 'react',
    system: SYSTEM,
    effort: 'medium',
    prompt: [
      worldBrief({ only: ['market'], news: 5 }),
      `<read>\n${await publicFacts(actor)}\n</read>`,
      parent && `It is a part of ${parent.name}, which alone can sell it.`,
      known &&
        `Its value was put at ${usd(known.cents, { compact: true })} on ${new Date(known.at).toDateString()}.`
    ]
      .filter(Boolean)
      .join('\n'),
    schema: Estimate
  });
  if (!(estimate.valuationUsd > 0)) return known ?? null;
  const worth: Worth = {
    cents: Math.round(Math.min(estimate.valuationUsd, 5e12) * 100),
    basis: estimate.basis.trim(),
    controller: estimate.controller.trim(),
    stance: estimate.stance.trim(),
    at: clock.now()
  };
  worths.set((s) => void (s.byId[companyId] = worth));
  return worth;
}

async function listedWorth(ticker: string): Promise<Worth | null> {
  const [cap, facts] = await Promise.all([marketCap(ticker), companyFacts(ticker)]);
  if (!cap) return null;
  return {
    cents: cap.cents,
    basis: `Market capitalisation: ${cap.shares.toLocaleString('en-US')} shares at today's price of ${ticker}.`,
    controller: `the board and the shareholders of ${facts?.symbol ?? ticker}`,
    stance: 'Its shares trade every day; for control the holders expect a premium.',
    at: clock.now()
  };
}
