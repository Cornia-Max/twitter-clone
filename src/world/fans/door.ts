import { clock, HOUR } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { getActor } from '../actors';
import { activeEmployees } from '../company';
import { bondLine, famesIn, isTheirs, onTheirMind, standingText, stanceOf, stanceWords } from '../fame';
import { MARK } from './mark';
import { names } from './who';
import type { Id } from '@/contracts/common';
import type { Fame } from '../fame';

/*
 * One source for every channel. Whoever writes a card of somebody puts `standMark(actor)` into it (./mark). On its way out
 * a question that is about a well-known name gets what everybody knows of that name, and each mark becomes how this one
 * person stands to it, so that a fan on X is a fan on Discord, in a mail and on the phone.
 */

/** What everybody gets with every question says nothing about what this one is about. */
const talkOf = (prompt: string): string =>
  prompt
    .replace(/<world>[\s\S]*?<\/world>/g, '')
    .replace(/<(powers|abilities|news|real_news|newer_than_your_memory)>[\s\S]*?<\/\1>/g, '')
    .replace(MARK, '');

const isStaff = (id: Id): boolean =>
  !!tryService('hq')?.insider(id) || activeEmployees().some(({ actorId }) => actorId === id);

/** Names of companies that exist only here have no fame, but may have people who believe in them. */
const ownNames = (talk: string): Pick<Fame, 'id' | 'name'>[] => {
  const said = talk.toLowerCase();
  return names().filter(({ own, name }) => own && said.includes(name.toLowerCase()));
};

function lineOf(id: Id, fames: Fame[], own: Pick<Fame, 'id' | 'name'>[]): string {
  const actor = getActor(id);
  if ((actor && (actor.kind !== 'persona' || actor.real)) || isStaff(id)) return '';
  const person = actor ?? { id };
  return [
    ...fames.map((fame) => {
      const known = bondLine(person, fame);
      if (known && stanceOf(person, fame) !== 'critic') return known;
      if (stanceOf(person, fame) === 'other') return '';
      const mind = onTheirMind(person, fame);
      return `${stanceWords(person, fame)}${stanceOf(person, fame) === 'fan' ? ' and takes its word' : ''}${mind ? `, on their mind: ${mind}` : ''}`;
    }),
    ...own.map((name) => bondLine(person, name))
  ]
    .filter(Boolean)
    .join('; ');
}

const PAPER = /^press\./;
const marked = (text: string): boolean => text.includes('⟦stands:');

/** The text with every mark taken out, and the names it is about. */
function read(text: string): { fames: Fame[]; people: string } {
  const talk = talkOf(text);
  // The name the player speaks for comes first.
  const fames = famesIn(talk, 4)
    .toSorted((a, b) => Number(isTheirs(b)) - Number(isTheirs(a)))
    .slice(0, 2);
  const own = ownNames(talk);
  const people = text.replace(MARK, (_, id: string) => {
    const line = fames.length || own.length ? lineOf(id, fames, own) : '';
    return line && `How they stand: ${line}`;
  });
  return { fames, people };
}

interface Question {
  prompt: string;
  task: string;
  history?: { role: 'user' | 'assistant'; content: string }[];
}

/** Every question to Claude that has to do with a well-known name, on its way out. */
export function knowingTheName<T extends Question>(given: T): T {
  // Work that takes many steps has the card of whoever does it in its first message.
  const request = given.history?.some(({ content }) => marked(content))
    ? {
        ...given,
        history: given.history.map((turn) =>
          marked(turn.content) ? { ...turn, content: read(turn.content).people } : turn
        )
      }
    : given;
  const { prompt, task } = request;
  if (!marked(prompt) && !PAPER.test(task)) return request;
  const { fames, people } = read(prompt);
  const text =
    fames.length && !prompt.includes('<standing>')
      ? `${people}\n${standingText(fames, `${task}|${Math.floor(clock.now() / HOUR)}`)}`
      : people;
  return { ...request, prompt: text };
}
