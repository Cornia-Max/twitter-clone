import type { Id } from '@/contracts/common';

/*
 * A place in the card of a person where src/world/fans/door.ts writes how they stand to the name a question is about. In a
 * file of its own, because the cards are written by modules that are loaded before everything that knows about names.
 */

export const MARK = /⟦stands:([^⟧]*)⟧/g;

/** Nobody puts a mark into a card that nobody would take out again. */
let open = false;
export const openMarks = (value: boolean): void => void (open = value);

export const standMark = (person: { id: Id } | undefined): string =>
  open && person ? `⟦stands:${person.id}⟧` : '';
