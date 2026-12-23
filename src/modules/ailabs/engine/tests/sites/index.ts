import { arena } from './arena';
import { artificialAnalysis } from './artificial-analysis';
import type { SiteId } from '../state';
import type { TestSite } from './site';

export const SITES: Record<SiteId, TestSite> = { aa: artificialAnalysis, arena };
export const SITE_IDS = Object.keys(SITES) as SiteId[];
/** The test site an organisation of the directory runs. */
export const siteOfHost = (host: string | undefined): TestSite | undefined =>
  Object.values(SITES).find((site) => site.host === host);
