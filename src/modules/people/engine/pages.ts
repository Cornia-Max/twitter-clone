import { clock } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { hash } from '@/kernel/rng';
import { newId } from '@/kernel/ids';
import { getActor } from '@/world/actors';
import { currentCompany } from '@/world/company';
import { controls } from '@/world/holdings';
import { orgOf } from '@/world/orgs';
import { PAGE } from './state';
import type { RealJob } from './boards';
import type { Id } from '@/contracts/common';

/*
 * The LinkedIn pages of the companies the player runs without having founded them. What the page of a real company says
 * is read elsewhere; this holds only what is different in this world, laid over it wherever the page or a job is shown.
 */

/** A position the company put up in this world. */
export interface OwnPosting extends RealJob {
  /** The advertisement in Markdown. */
  text: string;
}
export interface HousePage {
  tagline?: string;
  about?: string;
  website?: string;
  logoUrl?: string;
  coverUrl?: string;
  /** Post that stays on top. */
  pinnedId?: Id;
  /** Positions of its real job board that are taken down here. */
  jobsOff: { id: string; title: string }[];
  jobs: OwnPosting[];
}

export const pages = createSlice('linkedin_pages', () => ({ byId: {} as Record<Id, HousePage> }));

/** Who writes when this company does: the founded one has the page of the player, any other its own. */
export const authorOf = (companyId: Id): Id => (companyId === currentCompany()?.id ? PAGE : companyId);
export const leadsPage = (id: Id): boolean => id === PAGE || (!!getActor(id) && controls(id));
export const pageOf = (id: Id): HousePage | undefined => pages.get().byId[id];

export const changePage = (id: Id, recipe: (page: HousePage) => void): void =>
  pages.set((s) => recipe((s.byId[id] ??= { jobsOff: [], jobs: [] })));

export const pinPost = (authorId: Id, postId: Id | undefined): void =>
  changePage(authorId, (page) => void (page.pinnedId = postId));

/** All positions as they are in this world: what the companies here took down is gone, what they put up is there. */
export function layJobs(real: RealJob[], byId = pages.get().byId): RealJob[] {
  const all = Object.values(byId);
  if (!all.length) return real;
  const off = new Set(all.flatMap(({ jobsOff }) => jobsOff.map(({ id }) => id)));
  return [...all.flatMap(({ jobs }) => jobs), ...real.filter(({ id }) => !off.has(id))];
}
export const ownPosting = (id: string): OwnPosting | undefined =>
  Object.values(pages.get().byId)
    .flatMap(({ jobs }) => jobs)
    .find((job) => job.id === id);
export const isOff = (id: string): boolean =>
  Object.values(pages.get().byId).some(({ jobsOff }) => jobsOff.some((job) => job.id === id));

export function postOpening(
  companyId: Id,
  input: { title: string; location: string; text: string }
): OwnPosting {
  const actor = getActor(companyId);
  const domain = (actor && orgOf(actor)?.domain) ?? '';
  const id = `own-${hash(newId('job')) % 1_000_000_000}`;
  const job: OwnPosting = {
    id,
    title: input.title.trim().slice(0, 120),
    company: actor?.name ?? '',
    domain,
    location: input.location.trim().slice(0, 80),
    at: clock.now(),
    url: `https://www.linkedin.com/jobs/view/${id}`,
    text: input.text.trim()
  };
  changePage(companyId, (page) => void page.jobs.unshift(job));
  return job;
}
export const takeOff = (companyId: Id, job: Pick<RealJob, 'id' | 'title'>): void =>
  changePage(companyId, (page) => {
    if (page.jobs.some(({ id }) => id === job.id)) page.jobs = page.jobs.filter(({ id }) => id !== job.id);
    else if (!page.jobsOff.some(({ id }) => id === job.id))
      page.jobsOff.push({ id: job.id, title: job.title });
  });
export const putBack = (companyId: Id, jobId: string): void =>
  changePage(companyId, (page) => void (page.jobsOff = page.jobsOff.filter(({ id }) => id !== jobId)));
