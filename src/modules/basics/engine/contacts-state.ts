import { createSlice } from '@/kernel/slice';
import { belongsToPlayer } from '@/world/lookup';
import type { Id, Ms } from '@/contracts/common';

export interface Labelled {
  value: string;
  label: string;
}

/** An entry the player made, or their own version of somebody who is there anyway (`id` is then the actor's). */
export interface Entry {
  id: Id;
  actorId?: Id;
  first: string;
  last: string;
  company?: string;
  title?: string;
  phones: Labelled[];
  emails: Labelled[];
  address?: string;
  /** 'YYYY-MM-DD', or '--MM-DD' without a year. */
  birthday?: string;
  website?: string;
  notes?: string;
  /** data: or vfs: URL */
  photo?: string;
  createdAt: Ms;
  updatedAt: Ms;
}

export const contactsState = createSlice('basics_contacts', () => ({
  own: {} as Record<Id, Entry>,
  favourites: [] as Id[],
  /** Label → contact ids. */
  labels: {} as Record<string, Id[]>,
  /** Actors the player deleted from the list. */
  removed: [] as Id[],
  /** Deleted own entries, kept for 30 days. */
  /** `met`: the player never typed this one in, the phone only knew them. */
  trash: [] as { entry: Entry; at: Ms; met?: true }[],
  blocked: [] as string[],
  sort: 'first' as 'first' | 'last',
  viewed: [] as { id: Id; at: Ms }[],
  /** What somebody who rang from a number nobody has saved said their name was, by number. */
  heard: {} as Record<string, string>,
  /** Pairs the player said are two different people. */
  notSame: [] as string[]
}));

// Whom the player knows is nobody's business out there: their names never become part of a search.
belongsToPlayer('contacts', () =>
  Object.values(contactsState.get().own).flatMap(({ first, last, phones, emails }) => [
    `${first} ${last}`.trim(),
    ...[...phones, ...emails].map(({ value }) => value)
  ])
);
