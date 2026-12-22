import type { Ability, Actor } from '@/contracts/actors';
import type { Unsubscribe } from '@/contracts/common';

/**
 * What anybody in this world can really do. The module that owns a part of reality registers the powers that change it,
 * and everyone who has them uses them by their own choice: in the middle of a conversation, or on their own initiative.
 * That is why nobody has to script "a company sues you" or "a stranger reports you": they can, so sometimes they do.
 */
export interface Power extends Ability {
  /** 'talk': only makes sense while dealing with the player. 'alone': only on their own initiative. Default: both. */
  when?: 'talk' | 'alone';
  /** Never crowded out by other powers. For the few without which somebody would be on rails. */
  always?: boolean;
}

/**
 * The powers this actor has right now, in this state of the world, the most fitting first. Called often: cheap and
 * without side effects.
 */
export type PowerSource = (actor: Actor) => Power[];

const sources = new Map<string, PowerSource>();
/** More would drown the decision. Sources should offer what fits the moment, not everything imaginable. */
const MOST = 16;

/** `id` is the module's; ids of powers are global: 'post_on_x', 'sue', 'change_website'. */
export function grantPowers(id: string, source: PowerSource): Unsubscribe {
  sources.set(id, source);
  return () => void sources.delete(id);
}

export function powersOf(actor: Actor, when?: 'talk' | 'alone'): Power[] {
  const offers: Power[][] = [];
  const seen = new Set<string>();
  for (const [id, source] of sources)
    try {
      offers.push(
        source(actor).filter((power) => {
          if ((when && power.when && power.when !== when) || seen.has(power.id)) return false;
          return seen.add(power.id);
        })
      );
    } catch (error) {
      console.error(`[powers] ${id}`, error);
    }
  // Every module's best idea before anybody's second one, so that nobody is crowded out by who registered first.
  const powers: Power[] = [];
  for (let rank = 0; powers.length < seen.size; rank++)
    for (const offer of offers) if (offer[rank]) powers.push(offer[rank]);
  if (!when || powers.length <= MOST) return powers;
  const always = powers.filter((power) => power.always);
  return [...powers.filter((power) => !power.always).slice(0, MOST - always.length), ...always];
}
