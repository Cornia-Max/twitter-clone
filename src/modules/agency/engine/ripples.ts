import { SECOND } from '@/kernel/clock';
import { bus } from '@/kernel/bus';
import { chaos } from '@/kernel/rng';
import { actors, getActor } from '@/world/actors';
import { agreements } from '@/world/agreements';
import { travels } from '@/world/buzz';
import { controls } from '@/world/holdings';
import { orgActor, orgOf, ORGS } from '@/world/orgs';
import { hasWill, stir, tiesOf } from './attention';
import { agency } from './state';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { Headline } from '@/world/headlines';
import type { Rng } from '@/kernel/rng';
import type { Sector } from '@/world/orgs';

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const names = (text: string, name: string): boolean =>
  name.length > 2 && new RegExp(`(^|[^\\p{L}\\p{N}])${escaped(name)}($|[^\\p{L}\\p{N}])`, 'u').test(text);

/** Whose business it is when somebody unknown to them makes news. */
const WATCHERS: Sector[] = ['ai', 'ai', 'ai', 'evaluator', 'investor', 'platform', 'cloud', 'regulator'];

/**
 * Who hears of a piece of news and might have an opinion on it: whoever it names, friends and enemies of whoever did it,
 * people with a stake in the player when it is about them, and for bigger things somebody of the same trade.
 */
export function concernedBy(headline: Headline, random: Rng = chaos): Id[] {
  const { title, facts, actorId, about, importance } = headline;
  const text = `${title}\n${facts}`;
  const doer = actorId ? getActor(actorId) : undefined;
  const found = new Set<Id>();
  for (const org of ORGS) if (names(text, org.name)) found.add(orgActor(org).id);
  const known = Object.values(actors.get().byId).filter(hasWill);
  const near = known.filter(({ relation }) => relation.familiarity >= 5 || relation.notes.length > 1);
  for (const actor of near) if (names(text, actor.name)) found.add(actor.id);
  if (doer)
    for (const { other, mood } of tiesOf(doer.id).slice(0, 3)) if (Math.abs(mood) >= 15) found.add(other.id);
  if (about === 'player' || (actorId && controls(actorId))) {
    // Whoever has a contract with them has something to lose, and hears of it first.
    const bound = Object.values(agreements.get().items)
      .filter(({ status }) => status === 'signed')
      .map(({ counterpartyId }) => counterpartyId);
    for (const id of random.sample([...new Set(bound)], importance >= 0.15 ? 2 : 1)) found.add(id);
    for (const { id } of random.sample(near, importance >= 0.2 ? 3 : 1)) found.add(id);
  }
  if (importance >= 0.25) {
    const trade = doer && orgOf(doer)?.sector;
    const field = ORGS.filter(({ sector }) => sector === (trade ?? random.pick(WATCHERS)));
    for (const org of random.sample(field, importance >= 0.5 ? 2 : 1)) found.add(orgActor(org).id);
  }
  if (actorId) found.delete(actorId);
  return [...found].slice(0, importance >= 0.5 ? 8 : 6);
}

export const startRipples = (): Unsubscribe[] => [
  bus.on('headline', (headline) => {
    const { about, importance, title, facts, id } = headline;
    if (importance < (about === 'player' ? 0.06 : 0.12)) return;
    stir({
      actorIds: concernedBy(headline),
      about: facts.includes(title) ? facts : `${title}. ${facts}`,
      // The bigger it is, the sooner everybody concerned has heard of it.
      within: 2 * (travels(importance, 'concerned') ?? 0),
      because: id
    });
    // Something big does not wait for the next quarter of an hour: they decide when the first of them has heard of it.
    const first = Math.min(
      ...agency
        .get()
        .stirs.filter(({ because }) => because === id)
        .map(({ noticeAt }) => noticeAt)
    );
    if (importance >= 0.3 && Number.isFinite(first))
      agency.set((s) => void (s.nextBeatAt = Math.min(s.nextBeatAt, first + 30 * SECOND)));
  })
];
