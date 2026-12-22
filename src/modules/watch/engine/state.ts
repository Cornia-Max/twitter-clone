import { bus } from '@/kernel/bus';
import { createSlice } from '@/kernel/slice';
import type { Id, Ms } from '@/contracts/common';

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** People who paid on a site of the player turned away from it. `share` of its customers, 0..1. */
    'public.turned': { host: string; share: number; why: string; at: Ms };
    /** Rules that everybody can read were rewritten somewhere that is no page of its own. */
    'public.rewritten': { by: Id; name: string; host: string; before: string; now: string; at: Ms };
  }
}

/** Where something was said. */
export type PlaceKind = 'site' | 'terms' | 'post' | 'press' | 'mail';

/** One thing somebody claimed or promised where others could read it, in their own words. */
export interface Said {
  id: Id;
  /** 'player', a company of the player, or the actor of an organisation. */
  by: Id;
  /** The name it was said under. */
  name: string;
  words: string;
  /** What it promises, in plain words. */
  about: string;
  place: PlaceKind;
  /** 'acme.com', 'X', 'The Counting House'. */
  where: string;
  url: string;
  at: Ms;
  /** Until when it has to have happened. */
  dueAt?: Ms;
  /** 0 nobody relies on it .. 1 people pay or stay because of it. */
  weight: number;
  /** `gone`: taken back or no longer there, and nobody holds it against them. */
  state: 'stands' | 'kept' | 'broken' | 'gone';
  stateAt?: Ms;
  /** Why it counts as kept or broken. */
  note?: string;
}

/** One difference between what stood there and what stands there now. */
export interface Difference {
  was: string;
  now: string;
  /** What it means for whoever relied on it. */
  what: string;
}

/** A change somebody could have noticed, whether anybody did or not. */
export interface Change {
  id: Id;
  by: Id;
  name: string;
  place: PlaceKind;
  where: string;
  url: string;
  at: Ms;
  /** When the version before it was put there, as far as that is known. */
  before?: Ms;
  parts: Difference[];
  /** Words it goes back on. */
  broke: Id[];
  stakes: number;
  /** When somebody will look, and when somebody did. Neither: nobody comes by. */
  dueAt?: Ms;
  seenAt?: Ms;
  /** It was put back before anybody had seen it. */
  undoneAt?: Ms;
}

/** What one person made of it. */
export interface Voice {
  id: Id;
  actorId: Id;
  name: string;
  /** Who that is and why they looked, in a few words. */
  who: string;
  how: 'post' | 'mail' | 'support' | 'office' | 'deed';
  text: string;
  at: Ms;
  postId?: Id;
  threadId?: Id;
  /** Money they want back. */
  wantsCents?: number;
  paidCents?: number;
  left?: boolean;
  /** They let it rest. */
  settledAt?: Ms;
}

/** Something that is held against somebody in public. */
export interface Matter {
  id: Id;
  by: Id;
  name: string;
  title: string;
  at: Ms;
  changeId?: Id;
  saidIds: Id[];
  outageId?: Id;
  voices: Voice[];
  /** What the player or the company said to it since. */
  answers: { at: Ms; text: string; where: string }[];
  headlineId?: Id;
  /** How often people came back to it. */
  rounds: number;
  /** `quiet`: nobody talks about it any more. */
  status: 'open' | 'quiet';
  quietAt?: Ms;
}

/** One line on the site that collects reports of outages. */
export interface Report {
  id: Id;
  /** Absent for the player. */
  actorId?: Id;
  name: string;
  place: string;
  text: string;
  at: Ms;
}

/** Something that does not work, for whom and since when. */
export interface Outage {
  id: Id;
  by: Id;
  /** The product: 'Claude', 'acme.com'. */
  name: string;
  domain: string;
  /** What is not working. */
  what: string;
  from: Ms;
  endedAt?: Ms;
  /** Only known from the news: over by itself then. */
  until?: Ms;
  statusUrl?: string;
  reports: Report[];
  /** What the company has said on its status page or in the product, oldest first. */
  said: { at: Ms; text: string }[];
  /** How often people were asked about it, and whether they have had their say about the end. */
  rounds: number;
  closed?: boolean;
}

/** A page as anybody could have saved it. */
export interface Version {
  at: Ms;
  text: string;
}

/** Something published that nobody has read closely yet. */
export interface Unread {
  id: Id;
  by: Id;
  name: string;
  place: PlaceKind;
  where: string;
  url: string;
  at: Ms;
  text: string;
  /** What stood there before, when it is a page that changed. */
  before?: string;
  beforeAt?: Ms;
}

export const watch = createSlice(
  'watch',
  () => ({
    /** Newest first, all of them. */
    said: [] as Said[],
    changes: [] as Change[],
    matters: [] as Matter[],
    outages: [] as Outage[],
    inbox: [] as Unread[],
    /** By 'acme.com/' or 'acme.com/terms.html', newest version last. */
    pages: {} as Record<string, { by: Id; versions: Version[] }>,
    /** Pages that show an error to whoever opens them, by host. */
    broken: {} as Record<string, { at: Ms; what: string }>,
    /** Rounds about companies the player has nothing to do with, by the day. */
    others: [] as Ms[],
    /** Until when it is known what was not working. */
    lookedAt: 0 as Ms
  }),
  {
    compact: (s) => ({
      ...s,
      said: keep(s.said, 240, ({ state }) => state === 'stands'),
      changes: s.changes.slice(0, 80),
      matters: keep(s.matters, 60, ({ status }) => status === 'open'),
      outages: s.outages.slice(0, 40),
      inbox: s.inbox.slice(-20),
      pages: Object.fromEntries(
        Object.entries(s.pages)
          .sort(([, a], [, b]) => (b.versions.at(-1)?.at ?? 0) - (a.versions.at(-1)?.at ?? 0))
          .slice(0, 40)
          .map(([key, page]) => [key, { ...page, versions: page.versions.slice(-5) }])
      ),
      others: s.others.slice(-20)
    })
  }
);

/** The newest ones, and of the older ones those that still matter. */
function keep<T>(items: T[], most: number, matters: (item: T) => boolean): T[] {
  if (items.length <= most) return items;
  const recent = items.slice(0, Math.floor(most * 0.6));
  return [...recent, ...items.slice(recent.length).filter(matters)].slice(0, most);
}

export const saidById = (id: Id): Said | undefined => watch.get().said.find((one) => one.id === id);
export const changeById = (id: Id): Change | undefined => watch.get().changes.find((one) => one.id === id);
export const matterById = (id: Id): Matter | undefined => watch.get().matters.find((one) => one.id === id);
export const outageById = (id: Id): Outage | undefined => watch.get().outages.find((one) => one.id === id);

export function editMatter(id: Id, edit: (matter: Matter) => void): void {
  watch.set((s) => {
    const matter = s.matters.find((one) => one.id === id);
    if (matter) edit(matter);
  });
}
export function editOutage(id: Id, edit: (outage: Outage) => void): void {
  watch.set((s) => {
    const outage = s.outages.find((one) => one.id === id);
    if (outage) edit(outage);
  });
}

export const turnAway = (event: { host: string; share: number; why: string; at: Ms }): void =>
  bus.emit('public.turned', event);
