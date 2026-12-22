import { clamp } from '@/kernel/rng';
import { COMMUNITY, SECURE } from './hazards/impact';
import { dc, isOwned } from './state';
import type { Facility } from './hazards/impact';
import type { Machine, Site } from '@/contracts/compute';

const GENERATOR_START: Record<Site['redundancy'], number> = { none: 0.9, N: 0.95, 'N+1': 0.985, '2N': 0.998 };
const COOLING_SLACK: Record<Site['redundancy'], number> = { none: 0.1, N: 0.35, 'N+1': 0.86, '2N': 0.96 };
const HARDNESS: Record<Site['kind'], number> = { home: 0.45, lease: 0.65, colo: 0.92, build: 0.95 };

export function siteFacility(site: Site): Facility {
  return {
    upsMinutes: site.upsMinutes,
    generatorHours: site.generatorHours,
    generatorStart: site.generatorHours ? GENERATOR_START[site.redundancy] : 0,
    carriers: site.fibreCarriers,
    hardness: HARDNESS[site.kind],
    coolingSlack: clamp(
      COOLING_SLACK[site.redundancy] + site.upgrades.filter((u) => u.kind === 'cooling').length * 0.3,
      0,
      0.98
    )
  };
}

/** Machines under one roof share its fate; the key names the roof. */
export function facilityOf(machine: Machine): { key: string; facility: Facility } | null {
  if (isOwned(machine)) {
    const site = dc.get().sites[machine.datacenterId];
    return site ? { key: site.id, facility: siteFacility(site) } : null;
  }
  if (machine.kind !== 'pod') return null;
  return machine.tier === 'secure' || (machine.tier === 'spot' && machine.provider !== 'vast')
    ? { key: `${machine.provider}:${machine.regionId}`, facility: SECURE }
    : { key: `${machine.provider}:${machine.id}`, facility: COMMUNITY };
}
