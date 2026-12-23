import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { byTheirName } from '@/world/player';
import type { Id, Ms } from '@/contracts/common';
import type { FileEntry, Office, Officer, Taken } from '@/contracts/justice';
import type { Place } from '@/contracts/outside';

/** One arrest, from the car to the door that opens again. */
export interface Custody extends Taken {
  id: Id;
  at: Ms;
  /** On the way or at the station, waiting for a judge in a cell, or serving a sentence. */
  where: 'station' | 'cell' | 'prison';
  /** Where the door is shut. */
  place: Place;
  /** By then somebody has to have decided. */
  until: Ms;
  visitId?: Id;
  sergeantId?: Id;
  /** What the player said that was written down. */
  statement?: string;
  /** What was decided at the station. */
  outcome?: 'released' | 'warned' | 'bail' | 'held';
  caseId?: Id;
  /** A lawyer who was called and is not there yet. */
  coming?: { lawyerId: Id; at: Ms };
  /** Days taken off a sentence for how somebody behaved inside. */
  daysOff?: number;
  /** How often the case was called while they sat there and nobody brought them up. */
  notBroughtUp?: number;
}

export interface Wanted {
  since: Ms;
  why: string;
  caseId?: Id;
  /** When somebody last looked for them. */
  searchedAt?: Ms;
}

/** A copy of the own file, as the law lets everybody ask for it. */
export interface CopyRequest {
  id: Id;
  at: Ms;
  office: Office;
  readyAt: Ms;
}

/** "That is wrong": what came of it. */
export interface Correction {
  entryId: Id;
  at: Ms;
  text: string;
  answer?: string;
  /** The entry was changed or struck out. */
  granted?: boolean;
}

export const justice = createSlice(
  'justice',
  () => ({
    file: [] as FileEntry[],
    custody: null as Custody | null,
    wanted: null as Wanted | null,
    /** A car that is on its way with a warrant, and who sits in it. */
    car: null as { sentAt: Ms; arrivesAt: Ms } | null,
    team: null as { tries: number; officers: Officer[] } | null,
    /** The next real prison, looked up when somebody is arrested: a judge does not wait for a map. */
    prison: null as Place | null,
    copies: [] as CopyRequest[],
    corrections: [] as Correction[]
  }),
  { compact: (s) => ({ ...s, copies: s.copies.slice(0, 20), corrections: s.corrections.slice(0, 60) }) }
);

export const fileOf = (office?: Office): FileEntry[] =>
  justice.get().file.filter((entry) => !office || entry.office === office);

export function note(entry: Omit<FileEntry, 'id' | 'at'> & { at?: Ms }): void {
  // It is read by whoever it is about, and there they have a name.
  const text = byTheirName(entry.text.trim().replace(/\s+/g, ' ')).slice(0, 500);
  if (!text) return;
  justice.set((s) => {
    const known = s.file.find(
      ({ office, kind, ref }) => office === entry.office && kind === entry.kind && ref === entry.ref
    );
    if (known) Object.assign(known, { text, by: entry.by });
    else s.file.unshift({ ...entry, text, at: entry.at ?? clock.now(), id: newId('fe') });
  });
}

export const patchCustody = (change: Partial<Custody>): void =>
  justice.set((s) => void (s.custody && Object.assign(s.custody, change)));

const day = (at: Ms): string =>
  new Date(at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

/** The file as an officer reads it on the way there, newest first. */
export const fileText = (office: Office = 'police', most = 14): string => {
  const all = fileOf(office);
  if (!all.length) return 'Nothing on file about this person.';
  return [
    ...all.slice(0, most).map(({ at, kind, ref, by, text }) => `${day(at)} [${ref}] ${kind}, ${by}: ${text}`),
    ...(all.length > most ? [`and ${all.length - most} older entries`] : [])
  ].join('\n');
};
