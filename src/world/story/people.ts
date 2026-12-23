import { oneLine } from '@/brain/quote';
import type { Actor } from '@/contracts/actors';

/** One line for a list: name and what they are. */
export const describeActorShort = (actor: Actor): string =>
  oneLine([actor.name, actor.occupation || actor.headline].filter(Boolean).join(', ')).slice(0, 110);
