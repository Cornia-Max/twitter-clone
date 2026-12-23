import { brain, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { actorCard, getActor } from '@/world/actors';
import { activeEmployees } from '@/world/company';
import { mail } from '@/world/comms';
import { roles, roleTowards } from '@/world/inname';
import { usd } from '@/world/money';
import { grantPowers } from '@/world/powers';
import { tryService } from '@/kernel/services';
import { threadWith } from './by-mail';
import { Fresh, listings, toListing } from './listings';
import { change, pursuitOf, startPursuit } from './state';
import { openTalks } from './steps';
import { addLine, listen } from './talk';
import type { Actor } from '@/contracts/actors';
import type { Power } from '@/world/powers';
import type { Cents, Id, Unsubscribe } from '@/contracts/common';

/**
 * Somebody with a company of their own who talks with the player and would sell it. There is no marketplace between them:
 * they write by mail, and the adviser keeps the deal room.
 */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'market.direct': { actorId: Id; name: string; askCents: Cents; buyerId?: Id };
  }
}

const OWNS =
  /\b(founder|co-?founder|owner|ceo|chief executive|managing director|started|runs? (?:a|an|the|my|her|his))\b/i;
const isStaff = ({ id }: Actor): boolean =>
  activeEmployees().some(({ actorId }) => actorId === id) ||
  roles().some(({ companyId }) =>
    tryService('hq')
      ?.staff(companyId)
      .some(({ actorId }) => actorId === id)
  );

function mayOwn(actor: Actor): boolean {
  if (actor.kind !== 'persona' || actor.real || pursuitOf(actor.id) || !actor.handles.email?.includes('@'))
    return false;
  const words = [
    actor.occupation,
    actor.headline,
    actor.bio,
    ...actor.relation.notes.map(({ text }) => text)
  ];
  return OWNS.test(words.filter(Boolean).join(' ')) && !isStaff(actor);
}

const sold = (actor: Actor): boolean =>
  Object.values(listings.get().items).some((l) => l.founder.id === actor.id && l.status === 'sold');

function sale(actor: Actor): Power[] {
  if (!mayOwn(actor) || sold(actor)) return [];
  return [
    {
      id: 'open_sale',
      when: 'talk',
      what: `agree to talk about selling the whole company they founded or own. Only when the player has said that they, or the company they write for, want to buy it, and only when they themselves would think about it: the numbers and papers then go into a deal room kept by an adviser, and the conversation goes on there and by mail. Nothing is sold by it. text: the name of their company. amount: what they ask for all of it, in dollars.`,
      allow: ({ text, amount }) =>
        text?.trim()
          ? (amount ?? 0) >= 5000
            ? true
            : 'amount has to be what they ask, in dollars'
          : 'text has to be the name of the company',
      run: ({ text = '', amount = 0 }) => {
        schedule(
          'market.direct',
          {
            actorId: actor.id,
            name: oneLine(text)
              .split(/[,;:|]/)[0]
              .trim()
              .slice(0, 60),
            askCents: Math.round(amount) * 100,
            buyerId: roleTowards(actor.id)?.companyId
          },
          { in: MINUTE, key: `direct:${actor.id}` }
        );
        return `${actor.name} is ready to talk about selling ${oneLine(text).slice(0, 60)}, and asks ${usd(Math.round(amount) * 100)}.`;
      }
    }
  ];
}

const FILE = `Somebody who founded a small company is ready to talk about selling it. You put together the file a buyer gets: what the company is, its numbers, why it is for sale, and what the founder knows and has not said.
Everything they have said about it stays as it is; you only fill in what is open, with numbers that fit the price they ask and a company of that size. Most sellers are honest and forget to mention something.`;

async function open(input: { actorId: Id; name: string; askCents: Cents; buyerId?: Id }): Promise<void> {
  const founder = getActor(input.actorId);
  if (!founder || pursuitOf(founder.id)) return;
  const talk = mail
    .get()
    .items.filter(
      (m) => m.actorId === founder.id || m.to.some(({ email }) => email === founder.handles.email)
    )
    .filter((m) => m.folder !== 'drafts' && !m.sendAt)
    .sort((a, b) => a.at - b.at)
    .slice(-6)
    .map((m) => `${m.provenance === 'player' ? 'Buyer' : founder.name}: ${m.text.slice(0, 1800)}`)
    .join('\n\n');
  const fresh = await brain.json({
    task: 'market.listings',
    lane: 'react',
    system: FILE,
    prompt: `<founder>\n${actorCard(founder)}\n${founder.relation.notes.map(({ text }) => text).join('\n')}\n</founder>\n<mails>\n${talk}\n</mails>\nThe company is ${input.name}. They ask ${usd(input.askCents)} for all of it. founderName is ${founder.name}.`,
    schema: Fresh
  });
  if (pursuitOf(founder.id)) return;
  const domain = founder.handles.email!.split('@')[1].toLowerCase();
  const listing = toListing({ ...fresh, name: input.name, askUsd: input.askCents / 100 }, clock.now(), {
    founder,
    domain
  });
  listings.set((s) => void (s.items[listing.id] = listing));
  const p = startPursuit({
    companyId: founder.id,
    share: 1,
    listingId: listing.id,
    name: listing.name,
    buyerId: input.buyerId,
    thread: threadWith(founder.id),
    direct: true
  });
  change(p.id, (d) => {
    d.domain = domain;
    d.askCents = listing.askCents;
    d.worthCents = listing.askCents;
  });
  listen(p);
  openTalks(p.id, `${founder.name} is ready to talk about a sale`);
  addLine(p.id, {
    from: 'note',
    text: `${founder.name} put the file of ${listing.name} into the room: what it does, its numbers and the books of the last twelve months. Asked for: ${usd(listing.askCents)}.`
  });
}

export const startDirectSales = (): Unsubscribe[] => [
  grantPowers('market-direct', sale),
  onTask('market.direct', async (payload) => {
    try {
      await open(payload);
    } catch (error) {
      if (error instanceof BrainError) return { retryIn: HOUR };
      throw error;
    }
  })
];
