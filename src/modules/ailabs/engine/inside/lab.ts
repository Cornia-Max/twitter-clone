import { findOrg } from '@/world/orgs';
import { holdings } from '@/world/holdings';
import { labEntry } from '../race/labs';
import type { Holding } from '@/contracts/holdings';
import type { Id } from '@/contracts/common';

/** Companies a lab is a part of, by domain: whoever runs one of them decides about the lab as well. */
const PARENTS: Record<Id, string[]> = {
  google: ['google.com', 'abc.xyz'],
  meta: ['meta.com'],
  qwen: ['alibaba.com', 'alibabagroup.com'],
  xai: ['spacex.com'],
  amazon: ['amazon.com']
};

function belongs(labId: Id, { companyId, domain }: Holding): boolean {
  const entry = labEntry(labId);
  if (!entry) return false;
  const host = (domain ?? companyId.replace(/^org:/, '')).toLowerCase();
  if ([entry.domain, ...(PARENTS[labId] ?? [])].includes(host)) return true;
  const org = findOrg(entry.xHandle ?? entry.name);
  return companyId === `org:${org?.domain ?? entry.domain}`;
}

const find = (labId: Id, items: Record<Id, Holding>): Holding | undefined =>
  Object.values(items).find((holding) => holding.control && belongs(labId, holding));

/** The company through which the player decides about this lab, or nothing. */
export const chairOf = (labId: Id): Holding | undefined => find(labId, holdings.get().items);
export const useChair = (labId: Id): Holding | undefined =>
  holdings.use((s) => ({ chair: find(labId, s.items) })).chair;
