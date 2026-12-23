import { mirror } from '@/mirror';
import { actors, getActor } from '@/world/actors';
import { controls } from '@/world/holdings';
import { far, near, plainName } from '@/world/find-company';
import { usd } from '@/world/money';
import { fields, no } from '@/world/orders';
import { orgOf } from '@/world/orgs';
import { grantPowers } from '@/world/powers';
import { shortName } from '../engine/book';
import { companyIdOf, listedActor, meetCompany } from '../engine/register';
import { boardNeeded, purse } from './buyer';
import { shareIn } from './by-mail';
import { percent, pursuitOf } from './state';
import type { Actor } from '@/contracts/actors';
import type { MarketService } from '@/contracts/holdings';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { Power } from '@/world/powers';

/** The people of a company the player runs write to the owners of another one when they are told to. */

/** Whoever goes by that name: known here, listed somewhere, or found in the registers of the world. */
export async function companyCalled(name: string): Promise<Id | null> {
  const wanted = plainName(name.replace(/,?\s+(?:inc|corp|ltd|llc|plc|gmbh|ag|sa)\.?$/i, ''));
  if (wanted.length < 2) return null;
  const known = near(name).find(
    (hit) => plainName(hit.name) === wanted || hit.domain === name.trim().toLowerCase()
  );
  if (known) return known.pick();
  const met = Object.values(actors.get().byId).find(
    ({ kind, name: called }) => kind === 'org' && plainName(called) === wanted
  );
  if (met) return met.id;
  const listed = (await mirror.tickers(name).catch(() => [])).find(
    (hit) => !hit.etf && (plainName(shortName(hit.name)) === wanted || hit.symbol.toLowerCase() === wanted)
  );
  if (listed) {
    const id = companyIdOf(listed.symbol);
    listedActor(id, listed.name);
    await meetCompany(id, listed.name).catch(() => undefined);
    return id;
  }
  const hits = await far(name).catch(() => []);
  const best = hits.find((hit) => plainName(hit.name) === wanted) ?? hits[0];
  return (await best?.pick()) ?? null;
}

/** '$6 billion', '6bn', '250,000'. */
export function dollars(text: string | undefined): number | undefined {
  const [, value, unit] =
    /(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|m|mm|million|b|bn|billion)?\b/i.exec(text ?? '') ?? [];
  if (!value) return undefined;
  const size = { k: 1e3, t: 1e3, m: 1e6, b: 1e9 }[unit?.[0].toLowerCase() ?? ''] ?? 1;
  const sum = Number(value.replaceAll(',', '')) * size;
  return sum >= 1000 ? sum : undefined;
}

function orders(approach: MarketService['approach']): (actor: Actor) => Power[] {
  return (actor) => {
    if (actor.kind !== 'org' || !controls(actor.id)) return [];
    return [
      {
        id: 'offer_for_company',
        when: 'ordered',
        what: `write to the owners of another company and offer to buy it, or a part of it, for ${actor.name}. text: the name of that company alone on the first line, then "letter:" with the letter to its owners in the name of ${actor.name}, three to six sentences: who writes, why this company, what would change; then "price:" with the offer in dollars when the head named one, and "part:" in percent when it is not all of it. When the head only said what kind of company they want, the name of one that really exists and fits. The price is not paid by this: talks, contract and closing come first.`,
        run: async ({ text = '' }) => {
          const wish = fields(text, ['letter', 'price', 'part'], ['letter']);
          const name = wish.head.split('\n')[0].trim();
          if (!name) return no('text: the name of the company is missing');
          const companyId = await companyCalled(name);
          const target = companyId && getActor(companyId);
          if (!target) return no(`nobody found a company called "${name.slice(0, 60)}"`);
          if (companyId === actor.id) return no(`${actor.name} cannot buy itself`);
          if (controls(companyId)) return no(`${target.name} belongs to the house already`);
          const sector = orgOf(target)?.sector;
          if (sector === 'government' || sector === 'regulator')
            return no(`${target.name} is an authority, nobody can buy it`);
          const running = pursuitOf(companyId);
          if (running)
            return no(`talks with ${running.name} are running already, in the deal room of Fairbairn Vale`);
          const usdAsked = dollars(wish.price);
          const bidCents = usdAsked && Math.round(usdAsked * 100);
          const share = wish.part ? shareIn(`${wish.part.replace(/%|per ?cent/gi, '')} % of it`) : 1;
          const letter =
            wish.letter ||
            `${actor.name} would like to buy ${share < 1 ? `${percent(share)} of ` : ''}${target.name}${bidCents ? ` for ${usd(bidCents)}` : ''}. Are the owners open to a conversation?`;
          approach({ companyId, share, bidCents, message: letter, buyerId: actor.id });
          const buyer = { companyId: actor.id, name: actor.name };
          return `${actor.name} wrote to the owners of ${target.name} and offered to buy ${share < 1 ? `${percent(share)} of it` : 'all of it'}${bidCents ? ` for ${usd(bidCents)}` : ', without a number yet'}. They answer in their own time, by mail and in the deal room (https://fairbairnvale.com).${bidCents && boardNeeded({ buyer }, bidCents) ? ` That price needs the yes of the board before anybody signs.` : ''}${bidCents && purse({ buyer }) < bidCents ? ` ${actor.name} does not have that much cash today.` : ''}`;
        }
      }
    ];
  };
}

export const startOrders = (approach: MarketService['approach']): Unsubscribe[] => [
  grantPowers('market-house', orders(approach))
];
