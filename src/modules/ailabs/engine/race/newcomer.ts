import { bus } from '@/kernel/bus';
import { HOUR } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { getActor } from '@/world/actors';
import { chairOf } from '../inside/lab';
import { LABS } from './labs';
import { orgOfLab } from './releases';
import type { Unsubscribe } from '@/contracts/common';
import type { Headline } from '@/world/headlines';
import type { LabEntry } from './labs';
import type { Rng } from '@/kernel/rng';

const FIELD = /\b(ai|llms?|language model|speech model|image model|video model|chatbot|open weights)\b/i;
const named = ({ name }: LabEntry, text: string): boolean =>
  new RegExp(`\\b${name.split(' ')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text);

/** Whose business it is that the player has something out in their market: whoever is measured against it, or an attentive one. */
export function rivalsOf(
  { title, facts, tags, importance, actorId }: Headline,
  random: Rng = chaos
): LabEntry[] {
  const text = `${title} ${facts}`;
  // A lab's own news that also names the player is no product of theirs.
  const teller = actorId && getActor(actorId)?.name;
  if (teller && LABS.some((lab) => named(lab, teller))) return [];
  if (!tags.includes('ai') && !FIELD.test(text)) return [];
  const free = LABS.filter(({ id }) => !chairOf(id));
  const measured = free.filter((lab) => named(lab, text)).slice(0, 3);
  // The smaller the news, the likelier it is that nobody over there has seen it.
  const others = free.filter((lab) => !measured.includes(lab) && random.chance(importance * lab.fame * 0.35));
  return [...measured.filter(() => random.chance(0.3 + importance * 2)), ...others.slice(0, 2)];
}

/** The labs keep an eye on who else is out there. What they make of the player's company is up to them. */
export const watchNewcomers = (): Unsubscribe =>
  bus.on('headline', (headline) => {
    const { about, kind, title } = headline;
    if (about !== 'player' || !['model_release', 'product_launch', 'research', 'milestone'].includes(kind))
      return;
    for (const lab of rivalsOf(headline)) {
      const org = orgOfLab(lab.id);
      if (org)
        tryService('agency')?.stir({
          actorIds: [org.id],
          about: `On the table of the people at ${lab.name} who watch the competition: ${title}. They sell to the same customers as you, and whoever is behind it is a rival, a possible colleague, something to buy, or nobody to lose time on.`,
          within: 20 * HOUR
        });
    }
  });
