import { createSlice } from '@/kernel/slice';
import type { TranscriptLine } from '@/contracts/actors';
import type { EmergencyUnit } from '@/contracts/emergency';
import type { Id, Ms } from '@/contracts/common';
import type { Place } from '@/contracts/outside';
import type { Force } from '@/world/emergency-numbers';

export type Priority = 'immediate' | 'soon' | 'when_free';
export type Belief = 'real' | 'unsure' | 'mistake' | 'prank';

/** Somebody who came: enough to put them into a scene and to write a report in their name. */
export interface Responder {
  actorId: Id;
  name: string;
  rank: string;
  badge: string;
  presents: 'feminine' | 'masculine' | 'neutral';
  age: 'young' | 'middle' | 'older';
}

export interface Unit extends EmergencyUnit {
  priority: Priority;
  /** Why the control room sent them, in its words. */
  why: string;
  crew: Responder[];
  /** What is heard or seen when they get there, and their first words. */
  sign?: string;
  says?: string;
  status: 'on_the_way' | 'there' | 'gone' | 'called_off';
  visitId?: Id;
  /** Told that they can be heard. */
  heard?: boolean;
  /** Stands still because the caller may have meant their real life. Goes on when it was only for the game. */
  held?: boolean;
}

/** Everything that comes of one call for help. */
export interface Case {
  id: Id;
  /** What the control room files it under: '4471-22'. */
  number: string;
  openedAt: Ms;
  dialled: string;
  how: 'call' | 'text' | 'alarm';
  /** Country whose emergency services these are. */
  country: string;
  callIds: Id[];
  lines: TranscriptLine[];
  /** One sentence in the words of the control room. Empty until it is understood. */
  what: string;
  place: Place;
  /** What the caller said about where. */
  where: string;
  belief: Belief;
  /** What happens when the line goes dead before everything is said. */
  cutOff: 'nothing' | 'call_back' | 'send_police';
  calledBack: number;
  units: Unit[];
  /** What is really there. Fixed once, when the first unit is on its way, and never by the caller. */
  truth?: string;
  /** What the first people there find, as a fact: 'as_told', 'partly', 'nothing', 'invented'. */
  found?: 'as_told' | 'partly' | 'nothing' | 'invented';
  suggestions?: string[];
  /** What has happened since, oldest first. */
  log: { at: Ms; text: string }[];
  /** The player stepped out of the game for a moment; nobody plays on until they say so. */
  serious?: boolean;
  /** What they said about their real life, as fingerprints: these words never become part of a story. */
  aside?: number[];
  /** They made clear that everything until then was for the game. */
  playing?: Ms;
  /** A file that was open when this call came in, as long as nobody knows whether it is the same matter. */
  after?: Id;
  status: 'open' | 'closed';
  /** Statement taken: the reference the player gets. */
  report?: { ref: string; by: Id; at: Ms; text: string };
}

/** 'Emergency information' of the phone: what anybody can read on the locked screen. */
export interface MedicalCard {
  bloodType: string;
  allergies: string;
  medications: string;
  notes: string;
  organDonor: '' | 'Yes' | 'No';
  address: string;
}

export const emergency = createSlice(
  'emergency',
  () => ({
    cases: [] as Case[],
    card: {
      bloodType: '',
      allergies: '',
      medications: '',
      notes: '',
      organDonor: '',
      address: ''
    } as MedicalCard,
    contacts: [] as { name: string; phone: string }[]
  }),
  {
    compact: (s) => ({
      ...s,
      cases: s.cases.slice(0, 60).map((one, i) => (i < 12 ? one : { ...one, lines: one.lines.slice(-4) }))
    })
  }
);

/** Which file a call that is going on belongs to. */
export const onThePhone = new Map<Id, Id>();
/** Somebody is still telling the control room what happened. */
export const stillTalking = (caseId: Id): boolean => [...onThePhone.values()].includes(caseId);

export const caseOf = (id: Id): Case | undefined => emergency.get().cases.find((one) => one.id === id);

export function change(id: Id, edit: (one: Case) => void): void {
  emergency.set((s) => {
    const one = s.cases.find((other) => other.id === id);
    if (one) edit(one);
  });
}

export const changeUnit = (caseId: Id, unitId: Id, edit: (unit: Unit) => void): void =>
  change(caseId, (one) => {
    const unit = one.units.find(({ id }) => id === unitId);
    if (unit) edit(unit);
  });
export type { Force };
