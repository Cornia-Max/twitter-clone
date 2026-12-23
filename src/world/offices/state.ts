import { clock } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { getActor } from '@/world/actors';
import { companies } from '@/world/company';
import { headOffice as realOffice, officeKnown as realKnown, townName } from '@/world/head-office';
import type { Cents, GeoPlace, Id, Ms } from '@/contracts/common';
import type { HeadOffice } from '@/world/head-office';

/*
 * Where an organisation sits, for everybody who shows a place or needs one. The truth comes first (../head-office.ts);
 * what was decided in this world lies on top of it, with its date, and the real place stays with it.
 */

/** Somebody who works there and is asked to come along. */
export interface Mover {
  name: string;
  actorId?: Id;
  title: string;
  comes: boolean;
  says: string;
}

/** Somebody outside who has something to say about it: a mayor, a governor, the landlord. */
export interface Voice {
  who: string;
  says: string;
}

export interface MovePlan {
  to: GeoPlace;
  /** Where it sat when this was worked out. */
  from?: GeoPlace | null;
  /** Street and number, from the open map. */
  address?: string;
  spot?: { lat: number; lon: number };
  /** Rent of one desk in a month, there and where they are now. */
  deskCents: Cents;
  deskNowCents: Cents;
  desks: number;
  costs: { what: string; cents: Cents }[];
  totalCents: Cents;
  weeks: number;
  taxes: string;
  law: string;
  papers: string[];
  staff: Mover[];
  /** How many of all the others come, 0..1. */
  share: number;
  welcome: Voice;
  farewell: Voice;
  landlord: string;
  left: string;
}

export type MoveKind = 'move' | 'open' | 'close';
export interface Move extends Omit<MovePlan, 'from'> {
  id: Id;
  companyId: Id;
  /** Who acts as the organisation in this world. */
  actorId: Id;
  name: string;
  kind: MoveKind;
  from: GeoPlace | null;
  why: string;
  by: 'player' | 'themselves';
  decidedAt: Ms;
  /** Known outside from then on. */
  publicAt: Ms;
  /** The day itself. */
  dayAt: Ms;
  status: 'under_way' | 'done' | 'called_off';
  /** What has happened so far, oldest first. */
  log: { at: Ms; text: string }[];
}

export interface OtherOffice {
  id: Id;
  place: GeoPlace;
  address?: string;
  since: Ms;
}

interface Entry {
  companyId: Id;
  actorId: Id;
  /** Only what was changed in this world. */
  seat?: { place: GeoPlace; address?: string; spot?: { lat: number; lon: number }; since: Ms; from: string };
  others: OtherOffice[];
  /** Places it really has, or had, and gave up here. */
  closed: string[];
}

/** Worked out and not decided: it waits in the console. */
export interface Draft {
  kind: Exclude<MoveKind, 'close'>;
  plan: MovePlan;
  why: string;
  at: Ms;
  /** Who worked it out, when the player asked somebody. */
  by?: Id;
}

export const offices = createSlice(
  'offices',
  () => ({ byId: {} as Record<Id, Entry>, moves: [] as Move[], drafts: {} as Record<Id, Draft> }),
  {
    compact: (s) => ({
      ...s,
      // The seat itself stays for good; of the moves behind it the last ones are enough.
      moves: s.moves.filter((move, i) => move.status === 'under_way' || i < 60)
    })
  }
);

/** The same organisation goes by the id of the company and by that of whoever speaks for it. */
const entryIn = (byId: Record<Id, Entry>, id: Id): Entry | undefined =>
  byId[id] ?? Object.values(byId).find(({ actorId }) => actorId === id);
export const entryOf = (id: Id): Entry | undefined => entryIn(offices.get().byId, id);

export function editEntry(companyId: Id, actorId: Id, recipe: (entry: Entry) => void): void {
  offices.set((s) => {
    s.byId[companyId] ??= { companyId, actorId, others: [], closed: [] };
    recipe(s.byId[companyId]);
  });
}

/** What was said about the place. `since` and `real` are there only when it was changed in this world. */
export interface OfficeNow extends HeadOffice {
  since?: Ms;
  /** Where it really is, for the reader. */
  real?: HeadOffice;
}

const changed = (id: Id): OfficeNow | undefined => {
  const entry = entryOf(id);
  if (!entry?.seat) return undefined;
  const { place, address, spot, since, from } = entry.seat;
  const real = realKnown(id);
  return {
    place,
    ...(address && { address }),
    ...(spot && { spot }),
    since,
    from,
    url: real?.url ?? '',
    ...(real && { real })
  };
};

/** What is known without asking anybody. */
export const officeKnown = (id: Id): OfficeNow | undefined => changed(id) ?? realKnown(id);

/** The one question: where is it now? Null when nobody knows. */
export async function headOffice(id: Id): Promise<OfficeNow | null> {
  const now = changed(id);
  if (!now) return realOffice(id);
  if (now.real || companies.get().items[id]) return now;
  const real = await realOffice(id).catch(() => null);
  return real ? { ...now, real, url: real.url } : now;
}

/** 'Austin, Texas': only what is different from reality, so that a real profile keeps its own words otherwise. */
export function movedTo(id: Id | undefined): string | undefined {
  const place = id ? entryOf(id)?.seat?.place : undefined;
  return (
    place && [townName(place), place.region !== townName(place) && place.region].filter(Boolean).join(', ')
  );
}
export const useMovedTo = (id: Id | undefined): string | undefined => {
  offices.use((s) => (id ? entryIn(s.byId, id)?.seat : undefined));
  return movedTo(id);
};

/** The clock on the wall there, when it was moved in this world. */
export const zoneOfSeat = (id: Id): string | undefined => entryOf(id)?.seat?.place.timezone;

export const placeText = (place: GeoPlace): string =>
  [...new Set([place.city, place.region, place.country])].filter(Boolean).join(', ');

export const movesOf = (id: Id): Move[] =>
  offices.get().moves.filter(({ companyId, actorId }) => companyId === id || actorId === id);
export const underWay = (id: Id): Move | undefined =>
  movesOf(id).find(({ status }) => status === 'under_way');
export const useMoves = (id: Id): Move[] => {
  const moves = offices.use((s) => s.moves);
  return moves.filter(({ companyId, actorId }) => companyId === id || actorId === id);
};
export const useOthers = (id: Id): OtherOffice[] | undefined =>
  offices.use((s) => entryIn(s.byId, id)?.others);

export const saveDraft = (companyId: Id, draft: Draft | null): void =>
  offices.set((s) => {
    // Worlds from before there were drafts.
    s.drafts ??= {};
    if (draft) s.drafts[companyId] = draft;
    else delete s.drafts[companyId];
  });
export const useDraft = (companyId: Id): Draft | undefined => offices.use((s) => s.drafts?.[companyId]);

/** What somebody who works there thinks of the move that is under way, for a prompt about them. */
export function moverLine(actorId: Id): string | undefined {
  for (const move of offices.get().moves) {
    if (move.status !== 'under_way') continue;
    const one = move.staff.find((mover) => mover.actorId === actorId);
    if (one)
      return `The company ${headingOf(move)} on ${new Date(move.dayAt).toDateString()}. You were asked whether you come along and said ${one.comes ? 'yes' : 'no'}: "${one.says}" You can still change your mind for a good reason.`;
  }
  return undefined;
}

/** 'Austin, Texas; also Dublin': one line for a prompt about somebody who works there or speaks for it. */
export function officeLine(id: Id, now: Ms = clock.now()): string | undefined {
  const entry = entryOf(id);
  const move = movesOf(id).find(({ status, publicAt }) => status === 'under_way' && publicAt <= now);
  const name = getActor(entry?.actorId ?? id)?.name ?? companies.get().items[id]?.name;
  const parts = [
    entry?.seat && `Its head office is in ${placeText(entry.seat.place)} now.`,
    entry?.others.length &&
      `It also has offices in ${entry.others.map(({ place }) => townName(place)).join(', ')}.`,
    move && `It ${headingOf(move)} on ${new Date(move.dayAt).toDateString()}: ${move.why}`
  ].filter(Boolean);
  return parts.length && name ? `${name}: ${parts.join(' ')}` : undefined;
}

export const headingOf = ({ kind, to, from }: Pick<Move, 'kind' | 'to' | 'from'>): string =>
  kind === 'move'
    ? `moves its head office ${from ? `from ${townName(from)} ` : ''}to ${townName(to)}`
    : kind === 'open'
      ? `opens an office in ${townName(to)}`
      : `closes its office in ${townName(to)}`;
