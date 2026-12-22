import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { liquidCents } from '@/world/money';
import { noteAbout } from '@/world/actors';
import { changeIncident, crewOf, incidentOf, openingOf, threats } from './state';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { IncidentKind } from '@/contracts/security';
import type { StoredIncident } from './state';

/** The most one of these can cost without the player having agreed to anything. */
const MOST: Record<IncidentKind, Cents> = {
  key_misuse: 400_000,
  miner: 150_000,
  data_theft: 0,
  defacement: 0,
  flood: 60_000,
  card_testing: 0,
  takeover: 250_000,
  fraud: 2_000_000,
  insider: 0,
  lost_domain: 0
};
/** All of them together, in thirty days: a part of what the player has, never all of it. */
const SHARE = 0.08;
const FLOOR: Cents = 20_000;

/** What one more incident may still take. `have` is the money of whoever pays, by default the player's. */
export function roomCents(kind: IncidentKind, at: Ms = clock.now(), have: Cents = liquidCents()): Cents {
  const lost = Object.values(threats.get().incidents)
    .filter(({ startedAt }) => at - startedAt < 30 * DAY)
    .reduce((sum, { lossCents, status, capCents }) => sum + (status === 'active' ? capCents : lossCents), 0);
  // Counted before the losses, or every loss would make the next one smaller for no reason.
  const all = Math.max(FLOOR, (have + lost) * SHARE);
  return Math.round(clamp(all - lost, 0, MOST[kind]));
}

export function begin(
  input: Pick<StoredIncident, 'kind' | 'actorId' | 'ref' | 'target' | 'hold'> & {
    openingId?: Id;
    at: Ms;
    lastsMs: Ms;
    capCents?: Cents;
    trace?: string;
    status?: StoredIncident['status'];
    noticed?: boolean;
    taken?: StoredIncident['taken'];
  }
): StoredIncident {
  const { openingId, at, lastsMs, trace, status = 'active', ...rest } = input;
  const found = openingId ? openingOf(openingId) : undefined;
  const incident: StoredIncident = {
    noticed: false,
    ...rest,
    id: newId('inc'),
    opening: found && { id: found.id, kind: found.kind, what: found.what, where: found.where },
    startedAt: at,
    status,
    lossCents: 0,
    capCents: input.capCents ?? roomCents(input.kind, at),
    trace: trace ? [{ at, text: trace }] : [],
    until: at + lastsMs
  };
  threats.set((s) => {
    s.incidents[incident.id] = incident;
    if (s.crews[input.actorId]) s.crews[input.actorId].lastAt = Math.max(at, s.crews[input.actorId].lastAt);
  });
  changeIncident(incident.id, () => undefined, 'started');
  return incident;
}

export const trace = (id: Id, text: string, at: Ms = clock.now()): void =>
  changeIncident(id, (i) => void (i.trace = [...i.trace, { at, text }].slice(-30)));

export const notice = (id: Id): void => {
  if (incidentOf(id) && !incidentOf(id)?.noticed) changeIncident(id, (i) => void (i.noticed = true));
};

/** What it has cost by a moment: what the provider has really billed for a machine somebody else ordered. */
export function lossAt({ startedAt, kind, ref, lossCents }: StoredIncident, at: Ms): Cents {
  if (kind !== 'key_misuse') return lossCents;
  const billed = (tryService('cloud')?.usage({ from: startedAt, to: at }) ?? [])
    .filter(({ resourceId }) => resourceId === ref)
    .reduce((sum, { cents }) => sum + cents, 0);
  return Math.max(lossCents, Math.round(billed));
}

/** `byPlayer`: they did something about it, and whoever is behind it knows that they are awake. */
export function finish(id: Id, end: string, at: Ms = clock.now(), byPlayer = false): void {
  const incident = incidentOf(id);
  if (!incident || incident.status === 'over') return;
  changeIncident(
    id,
    (i) => {
      i.lossCents = lossAt(i, at);
      i.status = i.taken && !i.taken.leakedAt && !byPlayer ? 'held' : 'over';
      i.endedAt = at;
      i.end = end;
      i.trace = [...i.trace, { at, text: end }].slice(-30);
    },
    'ended'
  );
  if (byPlayer) noteAbout(incident.actorId, `Was thrown out of ${incident.target}: ${end}`, -4, 0);
}

export function lose(id: Id, cents: Cents): void {
  changeIncident(id, (i) => void (i.lossCents = i.lossCents + Math.max(0, Math.round(cents))));
}

export const patienceMs = (actorId: Id): Ms => clamp(crewOf(actorId)?.patienceDays ?? 3, 0.5, 60) * DAY;
