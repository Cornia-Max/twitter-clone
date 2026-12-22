import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { worldBrief } from '@/world/brief';
import { headlines } from '@/world/headlines';
import { ORGS } from '@/world/orgs';
import type { Headline } from '@/world/headlines';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

/**
 * How this world moves real shares. The real price is always the base; what happened only here (a simulated release, a
 * bid, a lawsuit, a chip order) is a jump on top of it that partly wears off. The factor is a pure function of time.
 */
export interface Jump {
  id: Id;
  ticker: string;
  at: Ms;
  /** 0.08 = eight percent up. */
  move: number;
  /** Part of the move that stays for good, 0..1. */
  lasting: number;
  /** The rest halves in this time. */
  halfLife: Ms;
  why: string;
  headlineId?: Id;
}

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'market.judge': Record<string, never>;
  }
}

const LARGEST = 0.35;
const LOWEST_FACTOR = 0.2;
const HIGHEST_FACTOR = 5;

export const jumps = createSlice(
  'market_jumps',
  () => ({ items: [] as Jump[], waiting: [] as Id[], judgedAt: 0 as Ms }),
  { compact: (s) => ({ ...s, items: s.items.slice(-600), waiting: s.waiting.slice(-40) }) }
);

export function factorOf(items: Jump[], ticker: string, at: Ms): number {
  let factor = 1;
  for (const jump of items)
    if (jump.ticker === ticker && jump.at <= at)
      factor *= 1 + jump.move * (jump.lasting + (1 - jump.lasting) * 0.5 ** ((at - jump.at) / jump.halfLife));
  return clamp(factor, LOWEST_FACTOR, HIGHEST_FACTOR);
}

export const worldFactor = (ticker: string, at: Ms = clock.now()): number =>
  factorOf(jumps.get().items, ticker, at);

export const jumpsOf = (ticker: string): Jump[] => jumps.get().items.filter((j) => j.ticker === ticker);
export const useJumps = (ticker: string): Jump[] =>
  jumps.use((s) => s.items.filter((j) => j.ticker === ticker));

/** The larger the news, the further a price may run. */
const cap = (importance: number): number => clamp(0.02 + importance * 0.4, 0.02, LARGEST);

export function addJump(input: Omit<Jump, 'id' | 'at'> & { at?: Ms; importance?: number }): Jump {
  const { importance = 1, ...rest } = input;
  const limit = cap(importance);
  const jump: Jump = {
    ...rest,
    id: newId('jump'),
    at: input.at ?? clock.now(),
    move: clamp(input.move, -limit, limit),
    lasting: clamp(input.lasting, 0, 1),
    halfLife: clamp(input.halfLife, 0.5 * DAY, 60 * DAY)
  };
  jumps.set((s) => void s.items.push(jump));
  return jump;
}

const Moves = z.object({
  moves: z
    .array(
      z.object({
        event: z.number().describe('number of the event'),
        ticker: z.string(),
        percent: z.number().describe('-35 to 35'),
        lasting: z.number().describe('0 to 1: part of the move that is still there in a year'),
        halfLifeDays: z.number().describe('0.5 to 60: how fast the rest wears off'),
        why: z.string().describe('what a trader would say, at most 12 words')
      })
    )
    .describe('0 to 6; empty when no listed company is worth more or less because of it')
});

const SYSTEM = `You are the stock market. You get events that happened in this world and decide which listed shares really move because of them, and how far.
Most events move nothing. A share moves only when the event changes what the company will earn, own, owe or be bought for, measured against its size: a contract worth millions does not move a company worth trillions, and a rival's product moves the leader by a percent or two at most. Large moves are for takeover bids (towards the price offered, less the doubt that it succeeds), lost lawsuits, bans, frauds and the failure of a main product. Suppliers, customers and competitors can move too, less than the company itself. What everybody expected is in the price already.
Fear wears off fast, facts stay. Use exchange tickers of companies listed in the United States only.`;

const known = [...new Set(ORGS.flatMap(({ ticker }) => (ticker ? [ticker] : [])))];

/** Other modules' share lists (positions, watchlist) that the market should keep in mind. */
let watched: () => string[] = () => [];
export const setWatched = (list: () => string[]): void => void (watched = list);

const worth = ({ importance, about }: Headline): boolean => importance >= (about === 'player' ? 0.2 : 0.1);

export async function judge(): Promise<void> {
  const { waiting } = jumps.get();
  const events = headlines
    .get()
    .items.filter(({ id }) => waiting.includes(id))
    .sort((a, b) => a.at - b.at)
    .slice(0, 8);
  if (events.length) {
    const tickers = [...new Set([...known, ...watched()])].slice(0, 80);
    const { moves } = await brain.json({
      task: 'market.judge',
      lane: 'ambient',
      system: SYSTEM,
      prompt: [
        worldBrief({ only: ['market'], news: 0 }),
        `<events>\n${events.map((e, i) => `${i + 1}. ${e.title}\n${e.facts}`).join('\n')}\n</events>`,
        `Tickers people here follow (others are fine): ${tickers.join(', ')}`
      ].join('\n'),
      schema: Moves
    });
    const seen = new Set<string>();
    for (const { event, ticker, percent, lasting, halfLifeDays, why } of moves.slice(0, 6)) {
      const headline = events[Math.round(event) - 1];
      const symbol = ticker.trim().toUpperCase().replace('.', '-');
      const key = `${headline?.id}:${symbol}`;
      if (!headline || !/^[A-Z][A-Z-]{0,6}$/.test(symbol) || seen.has(key) || Math.abs(percent) < 0.2)
        continue;
      seen.add(key);
      addJump({
        ticker: symbol,
        at: headline.at,
        move: percent / 100,
        lasting,
        halfLife: halfLifeDays * DAY,
        why: why.trim().slice(0, 140),
        headlineId: headline.id,
        importance: headline.importance
      });
    }
  }
  const done = new Set(waiting.filter((id) => !headlines.get().items.some((h) => h.id === id)));
  for (const { id } of events) done.add(id);
  jumps.set((s) => {
    s.waiting = s.waiting.filter((id) => !done.has(id));
    s.judgedAt = clock.now();
  });
  if (jumps.get().waiting.length) schedule('market.judge', {}, { in: MINUTE, key: 'market.judge' });
}

export function startJumps(): Unsubscribe[] {
  return [
    bus.on('headline', (headline) => {
      if (!worth(headline) || headline.tags.includes('market')) return;
      jumps.set((s) => void s.waiting.push(headline.id));
      // Several headlines often belong to one story: judge them together.
      schedule('market.judge', {}, { in: 4 * MINUTE, key: 'market.judge' });
    }),
    onTask('market.judge', async () => {
      if (!brainAvailable('ambient')) return { retryIn: 20 * MINUTE };
      try {
        await judge();
      } catch (error) {
        if (error instanceof BrainError) return { retryIn: 20 * MINUTE };
        throw error;
      }
    })
  ];
}
