import { clock, SECOND } from '@/kernel/clock';
import { provide } from '@/kernel/services';
import { contributeBrief } from '@/world/brief';
import { holdings } from '@/world/holdings';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { offerByMail, readsAsOffer } from '../deals/by-mail';
import { startDirectSales } from '../deals/direct';
import { startOrders } from '../deals/orders';
import { setInHand, startListings } from '../deals/listings';
import { startOwn } from '../deals/own';
import { startPapers } from '../deals/papers';
import { startPowers } from '../deals/powers';
import { deals, isRunning, percent, priceOf, startPursuit, viewOf } from '../deals/state';
import { learnWorth, startSteps } from '../deals/steps';
import { listen, startTalk, writeFirst } from '../deals/talk';
import { worthOf } from '../deals/worth';
import { freshQuote, pulse, toCents } from './book';
import { broker, positionsOf, startBroker, tickBroker, waitingSymbols } from './broker';
import { startDesk } from './desk';
import { jumps, setWatched, startJumps, worldFactor } from './jumps';
import { startYearly, tickYearly } from './yearly';
import type { MarketService } from '@/contracts/holdings';
import type { Ms, Unsubscribe } from '@/contracts/common';

/** Opens a deal and sends the first letter. Whether anyone answers is up to them. */
export const approach: MarketService['approach'] = ({ companyId, share, bidCents, message, buyerId }) => {
  const p = startPursuit({ companyId, share, bidCents, buyerId });
  listen(p);
  writeFirst(p, message);
  // What it is worth is known to them long before the player hears back.
  void learnWorth(p.id).catch(() => undefined);
  return p.id;
};

const service: MarketService = {
  async quote(ticker) {
    const quote = await freshQuote(ticker.toUpperCase());
    return quote
      ? {
          priceCents: toCents(quote.price),
          previousCents: toCents(quote.previousClose),
          currency: 'USD',
          at: clock.now(),
          realCents: toCents(quote.realPrice)
        }
      : null;
  },
  async valuation(companyId) {
    const worth = await worthOf(companyId);
    return worth && { cents: worth.cents, basis: worth.basis };
  },
  worldFactor,
  pursuits: () => Object.values(deals.get().items).map(viewOf),
  approach,
  offerByMail,
  readsAsOffer
};

function brief(): string[] {
  const lines: string[] = [];
  const owned = Object.values(holdings.get().items).filter(
    ({ share, control, seat }) => (control && !seat) || share > 0.001
  );
  if (owned.length)
    lines.push(
      `${playerName()} owns ${owned
        .slice(0, 6)
        .map((h) => `${percent(h.share)} of ${h.name}${h.control ? ' (controls it)' : ''}`)
        .join(', ')}.`
    );
  const open = Object.values(deals.get().items).filter((p) => isRunning(p) && p.known);
  if (open.length)
    lines.push(
      `Known takeover attempts of ${playerName()}: ${open
        .slice(0, 3)
        .map(
          (p) =>
            `${percent(p.share)} of ${p.name}${priceOf(p) ? ` for ${usd(priceOf(p)!, { compact: true })}` : ''} (${p.stage})`
        )
        .join('; ')}.`
    );
  const moved = jumps
    .get()
    .items.slice(-3)
    .filter(({ at, move }) => clock.now() - at < 5 * 86_400_000 && Math.abs(move) > 0.02);
  if (moved.length)
    lines.push(
      `Shares that moved: ${moved.map((j) => `${j.ticker} ${j.move > 0 ? '+' : ''}${(j.move * 100).toFixed(0)}% (${j.why})`).join('; ')}.`
    );
  return lines;
}

export function startMarket(): Unsubscribe[] {
  provide('market', service);
  contributeBrief('market', brief);
  setWatched(() => [
    ...positionsOf(broker.get().lots).map(({ symbol }) => symbol),
    ...(broker.get().lists[0]?.symbols ?? [])
  ]);
  setInHand(() =>
    Object.values(deals.get().items).flatMap((p) => (isRunning(p) && p.listingId ? [p.listingId] : []))
  );
  return [
    ...startJumps(),
    ...startBroker(),
    ...startYearly(),
    ...startDesk(),
    ...startTalk(),
    ...startPapers(),
    ...startSteps(),
    ...startPowers(),
    ...startDirectSales(),
    ...startOrders(approach),
    ...startOwn(),
    ...startListings()
  ];
}

export const marketTicks = [
  {
    everyMs: 5 * SECOND,
    run: (now: Ms): void => {
      pulse(waitingSymbols());
      void tickBroker(now).catch(() => undefined);
    }
  },
  { everyMs: 10 * 60 * SECOND, run: (now: Ms): void => void tickYearly(now).catch(() => undefined) }
];
