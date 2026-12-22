import { clock } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { tryService } from '@/kernel/services';
import type { Cents, GeoPlace, Id, Ms } from '@/contracts/common';
import type { Holding, Listing, Project, PropertyBook, Pursuit } from '@/contracts/property';

export type Result = { ok: true } | { ok: false; message: string };
export const ok: Result = { ok: true };
export const no = (message: string): Result => ({ ok: false, message });

export const property = createSlice(
  'property',
  () => ({
    listings: {} as Record<Id, Listing>,
    pursuits: {} as Record<Id, Pursuit>,
    holdings: {} as Record<Id, Holding>,
    projects: {} as Record<Id, Project>,
    saved: [] as Id[],
    /** Pages of a portal that have been filled, and when. */
    loaded: {} as Record<string, Ms>
  }),
  {
    compact: (s) => {
      const keep = new Set([...s.saved, ...Object.values(s.pursuits).map(({ listingId }) => listingId)]);
      const rest = Object.values(s.listings)
        .filter(({ id }) => !keep.has(id))
        .sort((a, b) => b.postedAt - a.postedAt)
        .slice(0, 220);
      for (const { id } of rest) keep.add(id);
      return {
        ...s,
        listings: Object.fromEntries(Object.entries(s.listings).filter(([id]) => keep.has(id)))
      };
    }
  }
);

export const book = (): PropertyBook => property.get();
export const listingById = (id: Id): Listing | undefined => property.get().listings[id];
export const pursuitById = (id: Id): Pursuit | undefined => property.get().pursuits[id];
export const holdingById = (id: Id): Holding | undefined => property.get().holdings[id];
export const projectById = (id: Id): Project | undefined => property.get().projects[id];
export const editListing = (id: Id, change: (one: Listing) => void): void =>
  property.set((s) => void (s.listings[id] && change(s.listings[id])));
export const editPursuit = (id: Id, change: (one: Pursuit) => void): void =>
  property.set((s) => void (s.pursuits[id] && change(s.pursuits[id])));
export const editHolding = (id: Id, change: (one: Holding) => void): void =>
  property.set((s) => void (s.holdings[id] && change(s.holdings[id])));
export const editProject = (id: Id, change: (one: Project) => void): void =>
  property.set((s) => void (s.projects[id] && change(s.projects[id])));

export const live = (holding: Holding): boolean => !holding.endedAt;
export const holdings = (): Holding[] => Object.values(property.get().holdings).filter(live);
/** The pursuit of a listing that still goes on. */
export const pursuitOf = (listingId: Id): Pursuit | undefined =>
  Object.values(property.get().pursuits).find(
    (one) => one.listingId === listingId && one.stage !== 'dead' && one.stage !== 'done'
  );

const rate = (currency: string): number => tryService('locality')?.perUsd(currency) ?? 1;
/** Local money to dollars in cents, and back. */
export const cents = (amount: number, currency: string): Cents => Math.round((amount / rate(currency)) * 100);
export const local = (dollars: Cents, currency: string): number => (dollars / 100) * rate(currency);
export const cash = (amount: number, currency: string): string =>
  tryService('locality')?.cash(amount, currency) ??
  `${currency} ${Math.round(amount).toLocaleString('en-US')}`;

export const fullAddress = ({ address, area, place }: Listing): string =>
  `${address}, ${area.includes(place.city) || area === place.city ? area : `${area}, ${place.city}`}`;
export const dayOf = (at: Ms, place?: GeoPlace): string =>
  new Date(at).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: place?.timezone });
export const now = (): Ms => clock.now();
export const sqft = (m2: number): number => Math.round((m2 * 10.7639) / 10) * 10;
/** Area as people say it there. */
export const areaText = (m2: number, units: 'imperial' | 'metric'): string =>
  units === 'imperial'
    ? `${sqft(m2).toLocaleString('en-US')} sq ft`
    : `${Math.round(m2).toLocaleString('en-US')} m\u00b2`;
