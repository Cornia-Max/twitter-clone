import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { Incident, IncidentKind, Opening, Shield } from '@/contracts/security';

/** What somebody makes their living, or their fun, with. */
export const TRADES = ['machines', 'keys', 'data', 'people', 'sites', 'cards', 'research'] as const;
export type Trade = (typeof TRADES)[number];

/** An attacker, or somebody who reports holes. The person or group behind it is an ordinary actor of the world. */
export interface Crew {
  actorId: Id;
  /** `finder` reports what is open and hopes for a reward, `beggar` asks for a reward for next to nothing. */
  role: 'crook' | 'vandal' | 'hired' | 'finder' | 'beggar';
  trades: Trade[];
  /** What they are after, in their own case. Never shown to the player. */
  motive: string;
  /** Days before they lose interest. */
  patienceDays: number;
  /** 0 clumsy .. 1 a professional */
  skill: number;
  /** Where they want to be paid. */
  payTo: string;
  /** What the player has paid them so far. They remember. */
  earnedCents: Cents;
  lastAt: Ms;
}

export interface StoredIncident extends Incident {
  actorId: Id;
  noticed: boolean;
  /** For `kind`-specific upkeep: the process on a machine, the rented machine, the last good version of a file. */
  hold: {
    workId?: Id;
    machineId?: Id;
    volume?: string;
    path?: string;
    text?: string;
    /** Fingerprint of the password when the account was taken. */
    lock?: string;
    service?: string;
    deploymentId?: Id;
    page?: string;
    /** They came back that often. */
    returns?: number;
  };
  /** When it stops by itself at the latest. */
  until: Ms;
}

/** A page that pretends to be somebody else's sign-in. */
export interface FakePage {
  host: string;
  /** Key of the service it imitates: 'google', 'chase'. */
  service: string;
  brand: string;
  actorId: Id;
  createdAt: Ms;
  opened?: Ms;
  /** Somebody pressed the button on it. What was typed is never read. */
  givenAt?: Ms;
  downAt?: Ms;
}

export const threats = createSlice(
  'threats',
  () => ({
    openings: {} as Record<Id, Opening>,
    lookedAt: 0 as Ms,
    incidents: {} as Record<Id, StoredIncident>,
    crews: {} as Record<Id, Crew>,
    /** When new ones were last looked for. */
    castAt: 0 as Ms,
    shields: {} as Record<string, Shield>,
    /** People whose access was taken away, by employee id. */
    closedAccess: {} as Record<Id, Ms>,
    /** People who were taught to look twice, by actor id. */
    trainedAt: {} as Record<Id, Ms>,
    /** Limits on card payments of the player's checkout. */
    cardLimitsAt: 0 as Ms,
    pages: {} as Record<string, FakePage>,
    /** Deployments whose routes were tried, with what they gave away. */
    probed: {} as Record<Id, { path: string; records: number; fields: string[] }[]>,
    /** When somebody last rang and said they were the bank, and the codes such people had sent to the player. */
    rangAt: 0 as Ms,
    codes: {} as Record<Id, string>
  }),
  {
    compact: (s) => {
      const old = clock.now() - 200 * DAY;
      return {
        ...s,
        incidents: Object.fromEntries(
          Object.entries(s.incidents).filter(([, i]) => i.status !== 'over' || (i.endedAt ?? 0) > old)
        ),
        probed: Object.fromEntries(Object.entries(s.probed).slice(-40))
      };
    }
  }
);

/** Keys that leaked, by opening. Only ever keys that somebody in this world has issued. */
export const loot = createSlice(
  'threats_loot',
  () => ({ keys: {} as Record<Id, { secret: string; issuerId: string }> }),
  { secret: true }
);

export const openings = (): Opening[] => Object.values(threats.get().openings);
export const openingOf = (id: Id): Opening | undefined => threats.get().openings[id];
export const incidentOf = (id: Id): StoredIncident | undefined => threats.get().incidents[id];
export const allIncidents = (): StoredIncident[] =>
  Object.values(threats.get().incidents).sort((a, b) => b.startedAt - a.startedAt);
export const running = (kind?: IncidentKind): StoredIncident[] =>
  allIncidents().filter((i) => i.status === 'active' && (!kind || i.kind === kind));
export const crewOf = (actorId: Id): Crew | undefined => threats.get().crews[actorId];

/** What the outside may know of an incident: never who is behind it. */
export function publicView(incident: StoredIncident): Incident & { noticed: boolean } {
  const { actorId: _, hold: __, until: ___, ...rest } = incident;
  return rest;
}

export function changeIncident(
  id: Id,
  edit: (incident: StoredIncident) => void,
  event: 'started' | 'changed' | 'ended' = 'changed'
): void {
  threats.set((s) => {
    if (s.incidents[id]) edit(s.incidents[id]);
  });
  const incident = incidentOf(id);
  if (incident) bus.emit('security.incident', { incident: publicView(incident), event });
}
