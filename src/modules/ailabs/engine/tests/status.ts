import { DAY } from '@/kernel/clock';
import { SITE_IDS, SITES } from './sites';
import { tests } from './state';
import type { Ms } from '@/contracts/common';
import type { SiteId } from './state';

export interface TestLine {
  site: SiteId;
  name: string;
  url: string;
  state: 'listed' | 'waiting' | 'left_out' | 'gone';
  /** When it went onto the page. */
  at?: Ms;
  place?: number;
}

type Lists = Pick<ReturnType<typeof tests.get>, 'due' | 'found'>;

/** Where a model of this world stands on every test site. Nothing for one that no site has heard of. */
export function linesFor(modelId: string, { due, found }: Lists = tests.get()): TestLine[] {
  const planned = due[modelId];
  if (!planned) return [];
  return SITE_IDS.map((site) => {
    const { name, url } = SITES[site];
    const result = found[modelId]?.[site];
    if (result)
      return {
        site,
        name,
        url,
        state: result.goneSince ? 'gone' : 'listed',
        at: result.at,
        place: result.place
      };
    return { site, name, url, state: planned[site] === null ? 'left_out' : 'waiting' };
  });
}

/** 'listed 3:10 PM' on the day itself, 'listed Dec 22' later. */
export function inWords({ site, state, at = 0 }: TestLine, now: Ms): string {
  if (state === 'gone') return 'not to be seen there right now';
  if (state === 'left_out') return site === 'swe' ? 'not handed in' : 'not tested';
  if (state === 'waiting')
    return site === 'arena' ? 'collecting votes' : site === 'swe' ? 'run is being checked' : 'not yet';
  const today = now - at < DAY && new Date(at).getDate() === new Date(now).getDate();
  return `listed ${
    today
      ? new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
      : new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  }`;
}
