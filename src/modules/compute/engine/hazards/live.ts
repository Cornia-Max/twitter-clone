import { HOUR } from '@/kernel/clock';
import { distanceKm } from '../regions';
import type { RegionSpec } from '../regions';
import type { Hazard } from '@/contracts/compute';
import type { HazardItem } from '@/contracts/mirror';

export interface LiveHazard {
  item: HazardItem;
  kind: Hazard['kind'];
  /** Severity for facilities. Agencies rate danger to people outdoors, which is a different scale. */
  severity: Hazard['severity'];
}

type Severity = Hazard['severity'];
const RULES: [RegExp, Hazard['kind'], warning: Severity, watch: Severity][] = [
  [/hurricane|typhoon/i, 'hurricane', 'severe', 'moderate'],
  [/tropical (storm|cyclone|depression)|storm surge/i, 'hurricane', 'moderate', 'minor'],
  [/tornado/i, 'storm', 'severe', 'moderate'],
  [/thunderstorm|high wind|extreme wind|derecho/i, 'storm', 'moderate', 'minor'],
  [/flash flood|flood/i, 'flood', 'moderate', 'minor'],
  [/heat/i, 'heatwave', 'moderate', 'minor'],
  [/ice storm|blizzard/i, 'winter_storm', 'severe', 'moderate'],
  [/winter|snow|freez|cold/i, 'winter_storm', 'moderate', 'minor'],
  [/red flag|fire/i, 'wildfire', 'minor', 'minor']
];

/** Translates a real alert into what it means for a building full of servers; null when it means nothing. */
export function readLive(item: HazardItem, region: RegionSpec): LiveHazard | null {
  const place = item.lat !== undefined && item.lon !== undefined ? { lat: item.lat, lon: item.lon } : null;
  const km = place ? distanceKm(place, region) : 0;

  if (item.kind === 'quake') {
    const magnitude = Number(/\bM\s?(\d(?:\.\d)?)/i.exec(item.title)?.[1] ?? 0);
    // Felt radius grows about tenfold every two magnitudes.
    const reach = 10 ** (0.5 * magnitude - 0.7);
    if (magnitude < 4.5 || km > reach) return null;
    const near = magnitude - Math.log10(Math.max(10, km)) * 1.2 + 1.2;
    const severity: Severity =
      near > 7 ? 'extreme' : near > 6.2 ? 'severe' : near > 5.3 ? 'moderate' : 'minor';
    return { item, kind: 'earthquake', severity };
  }

  if (item.kind === 'storm') {
    if (km > 450) return null;
    const severity: Severity =
      item.severity === 'extreme' ? (km < 120 ? 'extreme' : 'severe') : km < 120 ? item.severity : 'moderate';
    return { item, kind: 'hurricane', severity };
  }

  const rule = RULES.find(([pattern]) => pattern.test(item.title));
  if (!rule || /marine|small craft|rip current|coastal hazard|surf|test/i.test(item.title)) return null;
  const [, kind, warning, watch] = rule;
  if (/warning|emergency/i.test(item.title)) return { item, kind, severity: warning };
  if (/watch/i.test(item.title)) return { item, kind, severity: watch };
  // Advisories and statements are news about the weather, not about the power supply.
  return /advisory|statement|outlook/i.test(item.title) ? null : { item, kind, severity: item.severity };
}

export const liveEnd = (item: HazardItem, kind: Hazard['kind']): number =>
  item.endsAt ?? item.startsAt + (kind === 'earthquake' ? 6 : 12) * HOUR;
