import { getActor, rememberActor } from './actors';
import type { Ability, Actor, PlannedAction, TranscriptLine } from '@/contracts/actors';

/*
 * Behind an address or number nobody has met yet sits somebody made up by chance. Whoever writes to it has it from
 * somewhere, and mostly knows whom they write to: a freelancer, a cousin's friend. That is who sits there then.
 */

const fresh = (actor: Actor, transcript: TranscriptLine[]): boolean =>
  actor.kind === 'persona' &&
  !actor.real &&
  !actor.relation.notes.length &&
  transcript.every(({ from }) => from === 'player');

const ID = 'i_am_that_person';
const ability: Ability = {
  id: ID,
  what: 'they are who the player takes them for. text: full name; occupation and town, like "Rosa Lind; vet in Malmö". amount: how good they are with computers, 0 to 100',
  run: () => 'They are that person.'
};

/** For the first words a stranger gets: nothing for people who are somebody already. */
export function whoIsThere(
  actor: Actor | undefined,
  transcript: TranscriptLine[],
  /** The number they are reached at. An address tells a name, a number tells nothing. */
  number?: string
): {
  situation: string;
  abilities: Ability[];
  /** Has to be called in the end, with nothing when there was no answer. */
  settle: (actions?: PlannedAction[]) => void;
} | null {
  if (!actor || !fresh(actor, transcript)) return null;
  // With a name or trade made up by chance on the table nobody would become who the player means.
  rememberActor({
    ...actor,
    ...(number && { name: `whoever has the number ${number}` }),
    occupation: undefined,
    interests: []
  });
  return {
    situation: `Who sits behind this ${number ? 'number is not settled yet: no name, no occupation' : 'address is not settled yet: the name above is only read off it, and what they do in life stands nowhere'}. The player has it from somewhere. When the words are plainly meant for somebody (by name, trade, or how they know each other) and nothing speaks against it, they ARE that person, with a life, a temper and prices of their own, and i_am_that_person goes with the answer. It says nothing about whether they want what is asked. Only a real mix-up (${number ? '' : 'another name in the address, '}words without any sense for their reader) reaches the wrong person.`,
    abilities: [ability],
    settle: (actions) => {
      const chosen = actions?.find(({ abilityId }) => abilityId === ID)?.args;
      const { traits, occupation, interests } = actor;
      const now = { ...(getActor(actor.id) ?? actor), name: actor.name };
      if (!chosen) return void rememberActor({ ...now, occupation, interests });
      const [name, ...rest] = (chosen.text ?? '').split(';').map((part) => part.trim());
      const { amount } = chosen;
      rememberActor({
        ...now,
        ...(name && name.length < 60 && { name }),
        ...(rest.length && { occupation: rest.join(', ').slice(0, 120) }),
        ...(amount !== undefined && {
          traits: { ...traits, techSavvy: Math.min(1, Math.max(0, amount / 100)) }
        })
      });
    }
  };
}
