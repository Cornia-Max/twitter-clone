import type { Ability, AbilityArgs, Actor } from '@/contracts/actors';
import type { Ms, Unsubscribe } from '@/contracts/common';

/** When it happens. After an absence that lies in the past: stamp what you create with it. */
export interface Moment {
  at: Ms;
}

/**
 * What anybody in this world can really do. The module that owns a part of reality registers the powers that change it,
 * and everyone who has them uses them by their own choice: in the middle of a conversation, or on their own initiative.
 * That is why nobody has to script "a company sues you" or "a stranger reports you": they can, so sometimes they do.
 */
export interface Power extends Ability {
  /**
   * 'talk': only makes sense while dealing with the player. 'alone': only on their own initiative. 'ordered': only when
   * the player, who runs this company, has ordered what is being done. Default: 'talk' and 'alone'.
   */
  when?: 'talk' | 'alone' | 'ordered';
  /** Turns to the player in person. On their own initiative only those do it who have met or heard of them. */
  toPlayer?: boolean;
  /** Outsiders can see that it was done. The sentence `run` returns then becomes public knowledge. */
  public?: boolean;
  /** Something one does at a computer: not offered where they can sit down at theirs and really do it, see `converse`. */
  byHand?: boolean;
  /** How memorable it is, 0..1. Default 0.3. */
  weight?: number;
  /**
   * `run` already lets them say it themselves (a post, an article). Otherwise a public deed is announced, or not, by the
   * `agency` module in their own voice.
   */
  announces?: boolean;
  /** `run` has written it into the journal and the news itself. What it returns is only for whoever wanted it done. */
  recorded?: boolean;
  /** Powers that make no sense beside this one: they are left out while it is offered. */
  rulesOut?: string[];
  /** Does it. Returns one factual sentence about the result, or '' when it is recorded elsewhere. */
  run: (args: AbilityArgs, moment?: Moment) => string | Promise<string>;
}

/**
 * In front of what `run` returns when the thing was tried and did not come about, with the reason. It is told to whoever
 * tried it and is no news: nobody outside hears of it.
 */
export const NOT_DONE = 'Not done: ';

/** The powers this actor has right now, in this state of the world. Called often: cheap and without side effects. */
export type PowerSource = (actor: Actor) => Power[];

const sources = new Map<string, { source: PowerSource; always: boolean }>();
/** More would drown the decision. Sources should offer what fits the moment, not everything imaginable. */
const MOST = 16;

/**
 * `id` is the module's; ids of powers are global: 'post_on_x', 'sue', 'change_website'. `always` keeps them on the list
 * however long it gets.
 */
export function grantPowers(
  id: string,
  source: PowerSource,
  { always = false }: { always?: boolean } = {}
): Unsubscribe {
  const entry = { source, always };
  sources.set(id, entry);
  return () => {
    if (sources.get(id) === entry) sources.delete(id);
  };
}

export function powersOf(actor: Actor, when?: 'talk' | 'alone'): Power[] {
  const seen = new Set<string>();
  const pinned: Power[] = [];
  const hands: Power[][] = [];
  for (const [id, { source, always }] of sources)
    try {
      const hand = source(actor).filter((power) => {
        if ((when && power.when && power.when !== when) || seen.has(power.id)) return false;
        seen.add(power.id);
        return true;
      });
      if (always) pinned.push(...hand);
      else if (hand.length) hands.push(hand);
    } catch (error) {
      console.error(`[powers] ${id}`, error);
    }
  const out = new Set([...pinned, ...hands.flat()].flatMap(({ rulesOut = [] }) => rulesOut));
  if (out.size) {
    const stays = ({ id }: Power): boolean => !out.has(id);
    pinned.splice(0, pinned.length, ...pinned.filter(stays));
    for (const [i, hand] of hands.entries()) hands[i] = hand.filter(stays);
  }
  // Whoever can sit down at a computer does there what others only claim to have done: they see what is really the matter.
  if (when === 'alone' && hands.flat().some(({ id }) => id === 'own_project')) {
    for (const [i, hand] of hands.entries()) hands[i] = hand.filter(({ byHand }) => !byHand);
    for (const [i, power] of pinned.entries())
      if (power.id === 'own_idea')
        pinned[i] = {
          ...power,
          what: `${power.what} Not for looking at, checking, testing or changing something at a computer: that is own_project, here it would only be a claim.`
        };
  }
  if (!when) return [...hands.flat(), ...pinned];
  // When there is too much, every part of reality keeps its first few instead of the first module taking it all.
  const room = Math.max(0, MOST - pinned.length);
  const kept = new Set<Power>();
  for (let row = 0; kept.size < room && hands.some((hand) => row < hand.length); row++)
    for (const hand of hands) if (row < hand.length && kept.size < room) kept.add(hand[row]);
  return [...hands.flat().filter((power) => kept.has(power)), ...pinned];
}
