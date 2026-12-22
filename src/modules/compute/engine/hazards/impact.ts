import { HOUR, MINUTE } from '@/kernel/clock';
import type { Hazard } from '@/contracts/compute';
import type { Rng } from '@/kernel/rng';
import type { Ms } from '@/contracts/common';

export type Severity = Hazard['severity'];
export const LEVEL: Record<Severity, number> = { minor: 0, moderate: 1, severe: 2, extreme: 3 };
export const SEVERITIES: Severity[] = ['minor', 'moderate', 'severe', 'extreme'];

/** What stands between a hazard and the servers. */
export interface Facility {
  upsMinutes: number;
  generatorHours: number;
  /** Chance that the generator starts and takes the load when it is needed. */
  generatorStart: number;
  /** Independent fibre carriers. */
  carriers: number;
  /** 0 a wooden shed .. 1 a purpose-built bunker. */
  hardness: number;
  /** Spare cooling, 0 none .. 1 a complete second plant. */
  coolingSlack: number;
}

/** A Tier III hall as RunPod's secure partners run them, and a volunteer's rack behind one utility feed. */
export const SECURE: Facility = {
  upsMinutes: 10,
  generatorHours: 48,
  generatorStart: 0.985,
  carriers: 3,
  hardness: 0.9,
  coolingSlack: 0.85
};
export const COMMUNITY: Facility = {
  upsMinutes: 0,
  generatorHours: 0,
  generatorStart: 0,
  carriers: 1,
  hardness: 0.35,
  coolingSlack: 0.2
};

export interface Impact {
  cause: 'power' | 'network' | 'cooling' | 'structure';
  status: 'offline' | 'degraded';
  /** From the start of the hazard until the machines notice. */
  delayMs: Ms;
  durationMs: Ms;
  reason: string;
  derate?: number;
  /** Water, fire or shaking reached the hardware: disks and possibly servers are lost. */
  damaged: boolean;
}

type Four = readonly [number, number, number, number];
interface Profile {
  /** Chance of losing the utility feed, and how long it typically stays away (hours). */
  power?: { chance: Four; hours: Four };
  /** Chance of hall temperatures getting out of hand without spare cooling. */
  heat?: Four;
  /** Chance of physical damage to a building with no hardening at all. */
  damage?: Four;
  /** Chance per carrier of losing its route. */
  fibre?: { first: Four; other: number; hours: Four };
}

const PROFILES: Partial<Record<Hazard['kind'], Profile>> = {
  storm: {
    power: { chance: [0.02, 0.1, 0.32, 0.65], hours: [0.4, 1.5, 5, 14] },
    damage: [0, 0, 0.004, 0.03]
  },
  hurricane: {
    power: { chance: [0.15, 0.45, 0.8, 0.97], hours: [5, 18, 60, 150] },
    damage: [0.002, 0.02, 0.1, 0.35],
    fibre: { first: [0.05, 0.2, 0.45, 0.7], other: 0.4, hours: [6, 18, 48, 120] }
  },
  flood: {
    power: { chance: [0.01, 0.06, 0.2, 0.5], hours: [2, 6, 20, 72] },
    damage: [0.002, 0.02, 0.1, 0.4]
  },
  heatwave: {
    power: { chance: [0.004, 0.02, 0.08, 0.2], hours: [0.5, 1, 2, 4] },
    heat: [0.03, 0.12, 0.35, 0.6]
  },
  winter_storm: {
    power: { chance: [0.02, 0.1, 0.32, 0.6], hours: [1, 4, 14, 48] },
    fibre: { first: [0, 0.02, 0.06, 0.15], other: 0.2, hours: [3, 8, 16, 30] }
  },
  wildfire: {
    power: { chance: [0.01, 0.06, 0.25, 0.5], hours: [4, 14, 40, 90] },
    heat: [0.01, 0.03, 0.08, 0.15],
    damage: [0, 0, 0.01, 0.08]
  },
  earthquake: {
    power: { chance: [0.02, 0.12, 0.5, 0.9], hours: [0.5, 3, 14, 60] },
    damage: [0, 0.02, 0.12, 0.5],
    fibre: { first: [0, 0.03, 0.15, 0.5], other: 0.3, hours: [2, 8, 24, 72] }
  },
  grid_failure: { power: { chance: [1, 1, 1, 1], hours: [0.15, 0.8, 4, 18] } },
  fiber_cut: { fibre: { first: [1, 1, 1, 1], other: 0.04, hours: [1, 4, 9, 20] } }
};

const lognormal = (r: Rng, median: number, sigma: number): number => median * Math.exp(r.gauss(0, sigma));

const POWER_REASON: Partial<Record<Hazard['kind'], string>> = {
  storm: 'Utility power lost in a thunderstorm',
  hurricane: 'Utility power lost in the hurricane',
  flood: 'Substation shut down because of flooding',
  heatwave: 'Rolling blackout ordered by the grid operator',
  winter_storm: 'Utility power lost in the winter storm',
  wildfire: 'Lines de-energised because of a wildfire',
  earthquake: 'Utility power lost after the earthquake',
  grid_failure: 'Utility power failure'
};

/**
 * What one facility gets to feel of a hazard, or null when its protection holds. Every draw is taken from `r` in a
 * fixed order, so the same hazard and facility always end the same way.
 */
export function impactOf(
  hazard: Pick<Hazard, 'kind' | 'severity'>,
  facility: Facility,
  r: Rng
): Impact | null {
  const level = LEVEL[hazard.severity];

  if (hazard.kind === 'cooling_failure') {
    // A redundant unit takes over unless it fails as well.
    const survives = r.chance(facility.coolingSlack);
    const hours = lognormal(r, [0.6, 2, 5, 12][level], 0.5);
    if (survives) return null;
    return {
      cause: 'cooling',
      status: level >= 1 ? 'offline' : 'degraded',
      delayMs: 14 * MINUTE,
      durationMs: hours * HOUR,
      reason:
        level >= 1 ? 'Thermal shutdown after a cooling failure' : 'Thermal throttling: a cooling unit failed',
      derate: 0.55,
      damaged: false
    };
  }

  const profile = PROFILES[hazard.kind];
  if (!profile) return null;

  const damaged = r.chance((profile.damage?.[level] ?? 0) * (1 - facility.hardness));
  const repairDays = r.float(2, 9);
  if (damaged)
    return {
      cause: 'structure',
      status: 'offline',
      delayMs: r.float(0.2, 3) * HOUR,
      durationMs: repairDays * 24 * HOUR,
      reason:
        hazard.kind === 'flood' || hazard.kind === 'hurricane'
          ? 'Water reached the server room'
          : 'The building was damaged',
      damaged: true
    };

  if (profile.power) {
    const lost = r.chance(profile.power.chance[level]);
    const outage = lognormal(r, profile.power.hours[level], 0.7);
    const starts = r.chance(facility.generatorStart);
    const upsHours = facility.upsMinutes / 60;
    if (lost && outage > upsHours) {
      const reason = POWER_REASON[hazard.kind] ?? 'Utility power failure';
      if (!facility.generatorHours || !starts)
        return {
          cause: 'power',
          status: 'offline',
          delayMs: upsHours * HOUR,
          // Servers come back when the grid does, or once somebody has got the generator going.
          durationMs:
            Math.max(0.1, (facility.generatorHours ? Math.min(outage, 3) : outage) - upsHours) * HOUR,
          reason: facility.generatorHours ? `${reason}; the generator did not start` : reason,
          damaged: false
        };
      // Fuel trucks keep a professional site going through anything short of a regional catastrophe.
      const runtime = facility.generatorHours * (level < 3 && facility.hardness > 0.7 ? 4 : 1);
      if (outage > runtime + upsHours)
        return {
          cause: 'power',
          status: 'offline',
          delayMs: (upsHours + runtime) * HOUR,
          durationMs: (outage - runtime - upsHours) * HOUR,
          reason: `${reason}; the generator ran out of fuel`,
          damaged: false
        };
    }
  }

  if (profile.fibre) {
    let alive = facility.carriers;
    if (r.chance(profile.fibre.first[level])) alive--;
    for (let i = 1; i < facility.carriers; i++) if (r.chance(profile.fibre.other)) alive--;
    const hours = lognormal(r, profile.fibre.hours[level], 0.5);
    if (alive <= 0)
      return {
        cause: 'network',
        status: 'offline',
        delayMs: 0,
        durationMs: hours * HOUR,
        reason: 'Network unreachable: all uplinks are down',
        damaged: false
      };
  }

  if (profile.heat && r.chance(profile.heat[level] * (1 - facility.coolingSlack)))
    return {
      cause: 'cooling',
      status: 'degraded',
      delayMs: r.float(1, 5) * HOUR,
      durationMs: r.float(3, 9) * HOUR,
      reason: 'Thermal throttling: intake air is too hot',
      derate: 0.6,
      damaged: false
    };
  return null;
}
