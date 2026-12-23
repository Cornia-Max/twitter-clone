import { tryService } from '@/kernel/services';
import type { GeoPlace } from '@/contracts/common';
import type { Holding, Listing, Project, PropertyBook, PropertyService, Pursuit } from '@/contracts/property';

const EMPTY: PropertyBook = { listings: {}, pursuits: {}, holdings: {}, projects: {}, saved: [] };
const nothing = <T>(select: (book: PropertyBook) => T): T => select(EMPTY);

export const property = (): PropertyService | undefined => tryService('property');
/** Everything about the player's buildings, kept up to date. Empty without the property module. */
export function useBook(): PropertyBook {
  const { use } = property() ?? { use: nothing };
  return use((book) => ({
    listings: book.listings,
    pursuits: book.pursuits,
    holdings: book.holdings,
    projects: book.projects,
    saved: book.saved
  }));
}
export const holdingOfSite = (book: PropertyBook, siteId: string): Holding | undefined =>
  Object.values(book.holdings).find((h) => h.siteId === siteId);

/** Local money, for prices named by people of the place. */
export const local = (amount: number, currency: string): string =>
  tryService('locality')?.cash(amount, currency) ??
  amount.toLocaleString('en-US', { style: 'currency', currency, maximumFractionDigits: 0 });
export const usd0 = (cents: number): string =>
  (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
/** '$1.2 M', where a column is narrow. */
export const brief = (cents: number): string => {
  const value = Math.abs(cents / 100);
  const text =
    value >= 1e6
      ? `$${(value / 1e6).toFixed(value >= 1e7 ? 1 : 2)} M`
      : value >= 1e4
        ? `$${Math.round(value / 1000)} k`
        : `$${Math.round(value).toLocaleString('en-US')}`;
  return cents < 0 ? `-${text}` : text;
};
export const area = (m2: number, { countryCode }: Pick<GeoPlace, 'countryCode'>): string =>
  ['US', 'GB', 'JM'].includes(countryCode)
    ? `${Math.round(m2 * 10.7639).toLocaleString('en-US')} sq ft`
    : `${Math.round(m2).toLocaleString('en-US')} m²`;
/** A height or a distance as people say it there: feet in the States and Jamaica. */
export const span = (m: number, { countryCode }: Pick<GeoPlace, 'countryCode'>): [string, string] =>
  ['US', 'JM'].includes(countryCode)
    ? [Math.round(m * 3.281).toLocaleString('en-US'), 'ft']
    : [m < 20 ? m.toFixed(1) : Math.round(m).toLocaleString('en-US'), 'm'];
export const sizeOf = (one: Listing): string => area(one.floorM2 || one.lotM2, one.place);
export const knownFaults = (one: Listing, ids: string[]): Listing['secret']['faults'] =>
  one.secret.faults.filter(({ id }) => ids.includes(id));

export const PURSUIT: Record<Pursuit['stage'], { label: string; colour: string }> = {
  talking: { label: 'Talking', colour: '#5794f2' },
  exclusive: { label: 'Reserved for you', colour: '#73bf69' },
  contract: { label: 'Contract', colour: '#b877d9' },
  closing: { label: 'Closing', colour: '#ff9830' },
  done: { label: 'Yours', colour: '#73bf69' },
  dead: { label: 'Over', colour: '#6e7079' }
};
export const PROJECT: Record<Project['stage'], { label: string; colour: string }> = {
  planning: { label: 'Planning', colour: '#5794f2' },
  bidding: { label: 'Out for bids', colour: '#b877d9' },
  contracted: { label: 'Contract signed', colour: '#b877d9' },
  building: { label: 'Under construction', colour: '#ff9830' },
  inspection: { label: 'Inspection', colour: '#ff9830' },
  defects: { label: 'Defects list', colour: '#fade2a' },
  done: { label: 'Handed over', colour: '#73bf69' },
  stopped: { label: 'Stopped', colour: '#f2495c' }
};
export type Run = (
  result: { ok: true } | { ok: false; message: string } | undefined,
  done?: string
) => boolean;
