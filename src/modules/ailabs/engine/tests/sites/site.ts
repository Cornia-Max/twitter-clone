import type { Ms } from '@/contracts/common';
import type { LabModel, TestResult } from '@/contracts/race';
import type { PageEdit } from '@/contracts/sites';
import type { Found, SiteId } from '../state';

/** A page of the site as it looks with everything it has tested in this world. */
export interface ChangedPage {
  path: string;
  edits: PageEdit[];
  until?: Ms;
}

/** What one test site does with a model. How its pages change is known to its own file and to nobody else. */
export interface TestSite {
  id: SiteId;
  /** As the directory of organisations knows it. */
  host: string;
  name: string;
  /** Where the player finds it. */
  url: string;
  /** Tests a model. Null: not now, try again later. */
  test(model: LabModel, at: Ms): Promise<Omit<Found, 'at'> | null>;
  /** What it publishes about it: two or three sentences with the numbers. */
  report(model: LabModel, found: Found): { title: string; facts: string; results?: TestResult[] };
  /** Its pages with all of these on them. Not for a site that this phone draws itself. */
  pages?(listed: { model: LabModel; found: Found }[]): ChangedPage[];
}
