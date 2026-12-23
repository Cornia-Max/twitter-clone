import type { Cents, Id, Ms } from './common';
import type { Place, Visit } from './outside';

/** An officer as a scene knows them. */
export interface Officer {
  actorId: Id;
  name: string;
  rank: string;
  badge: string;
  presents: 'feminine' | 'masculine' | 'neutral';
  age: 'young' | 'middle' | 'older';
}

export type Office = 'police' | 'tax' | 'registry' | 'data' | 'regulator' | 'customs' | 'ministry' | 'court';

/** One line in the file an office keeps about the player. Nothing in it is ever forgotten. */
export interface FileEntry {
  id: Id;
  at: Ms;
  office: Office;
  kind: 'call' | 'warning' | 'fine' | 'report' | 'visit' | 'arrest' | 'charge' | 'court' | 'hint' | 'note';
  /** What the office files it under. */
  ref: string;
  /** Who wrote it. */
  by: string;
  text: string;
}

/** Somebody the police has put into the car. */
export interface Taken {
  /** Stays the same for one arrest. */
  ref: Id;
  /** The station they are on the way to. */
  station: Place;
  country: string;
  reason: string;
  officers: Officer[];
  /** The police force, as a party in court. */
  forceId: Id;
  force: string;
  /** The highest fine for it there. */
  maxFineCents: Cents;
  /** What the police knows about it, one sentence each. */
  facts: string[];
  /** The case whose hearing they missed, when it was a warrant of the court. */
  caseId?: Id;
}

export interface JusticeService {
  /** Whoever deals with the player reads this first. Empty when there is nothing. */
  file(office?: Office): FileEntry[];
  /** Something for the file. What stands in it already under the same `ref` and `kind` is replaced. */
  note(entry: Omit<FileEntry, 'id' | 'at'> & { at?: Ms }): void;
  /** Another senseless emergency call. Who has to be sent because of it, and with what in mind; null for nobody. */
  misuse(call: {
    ref: string;
    count: number;
    what: string;
    dialled: string;
  }): { priority: 'immediate' | 'soon'; why: string } | null;
  /** The final written warning for calls without an emergency is in the file. */
  lastWarningGiven?(): boolean;
  /** A police car that comes for the player with a warrant. */
  car?(): { sentAt: Ms; arrivesAt: Ms } | null;
  /** From the arrest on: station, lawyer, bail. */
  book(taken: Taken): void;
  /** Where the player is locked up, and until when. */
  held(): {
    place: Place;
    why: string;
    until: Ms;
    next?: { at: Ms; label: string };
    /** What waits for them right where they are: the counter of the station, their own hearing. */
    visit?: { id: Id; label: string };
    /** In a cell there is always somebody to talk to. */
    inside?: { label: string; visit: () => Omit<Visit, 'id' | 'status'> };
  } | null;
  /** In a cell and in a courtroom nobody's phone rings: callers get the voicemail. */
  phoneAway?(): boolean;
  /** Somebody walks into a police station. When that one is looked for, the counter has something to say about it. */
  counter?(place: Place): Omit<Visit, 'id' | 'status'> | null;
  /** The court has set a new day: nobody has to fetch them for the old one any more. */
  lift?(caseId: Id): void;
  /** Why the police look for the player, or null. */
  wanted?(): string | null;
  /** Somebody who is wanted was recognised there and is kept until a car comes. */
  seen?(place: Place): void;
  /** They did not come to court, or ran. */
  want(input: { why: string; caseId?: Id }): void;
  /** A lawyer comes to where the player is held or heard. */
  bring?(lawyerId: Id, place: Place, after?: Ms): void;
  /** Time to be spent inside, by order of a court. */
  jail(input: { days: number; caseId: Id; why: string }): void;
  /** A higher court has made that shorter: `days` in all, 0 for free now. */
  shorten?(caseId: Id, days: number): void;
}

declare module '@/kernel/services' {
  interface Services {
    justice: JusticeService;
  }
}
