import { clock, DAY, HOUR } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { isUp, ownedNodes } from '../machines';
import { smoothNoise } from '../market/offers';
import { loadAt, serverWatts, statusAt } from '../power';
import { regionById } from '../regions';
import { dc, hazardState } from '../state';
import { chainOf } from './plant';
import type { Site, SiteClimate } from '@/contracts/compute';
import type { RegionSpec } from '../regions';
import type { Id, Ms } from '@/contracts/common';

/** Outdoor temperature from the site's climate: season, time of day, passing weather, and any heatwave under way. */
export function outsideC(region: RegionSpec, at: Ms): number {
  const { meanC, swingC } = region.climate;
  const season = -Math.cos((2 * Math.PI * (at / DAY - 20)) / 365.25);
  const localHour = (((at / HOUR + region.lon / 15) % 24) + 24) % 24;
  const daily = Math.cos((2 * Math.PI * (localHour - 15.5)) / 24) * (region.climate.meanC > 26 ? 3.5 : 5);
  const weather = (smoothNoise(`weather:${region.id}`, at, 3.5 * DAY) - 0.5) * 9;
  let extra = 0;
  for (const h of Object.values(hazardState.get().items))
    if (h.regionId === region.id && h.startsAt <= at && (h.endsAt ?? Infinity) > at) {
      if (h.kind === 'heatwave') extra = Math.max(extra, h.severity === 'minor' ? 4 : 8);
      if (h.kind === 'winter_storm') extra = Math.min(extra, -7);
    }
  return meanC + swingC * season + daily + weather + extra;
}

/** Heat the plant can carry away, kW, on a day of this temperature. */
export function coolingKw(site: Site, outside: number): number {
  const added = site.upgrades.filter((u) => u.kind === 'cooling' && u.readyAt <= clock.now()).length;
  // A flat has its own air conditioning (or an open window in winter); halls are designed for their critical load.
  const base =
    site.kind === 'home'
      ? 2.6 + Math.max(0, 14 - outside) * 0.12 + added * 5.3
      : site.powerKw * (1.12 + added * 0.35);
  return base * (1 - clamp((outside - 32) * 0.022, 0, 0.45));
}

export function siteItKw(siteId: Id, at: Ms): number {
  let watts = 0;
  for (const node of ownedNodes(siteId)) {
    const status = statusAt(node.id, at);
    if (status && isUp(status)) watts += serverWatts(node, loadAt(node.id, at).util);
  }
  return watts / 1000;
}

/** Temperatures and power of a site at any instant, from what its servers were doing then. */
export function siteClimate(siteId: Id, at: Ms = clock.now()): SiteClimate | undefined {
  const site = dc.get().sites[siteId];
  const region = site && regionById(site.regionId);
  if (!site || !region) return undefined;
  const chain = site.plant && chainOf(siteId, at);
  if (chain)
    return {
      at,
      outsideC: Math.round(chain.outsideC * 10) / 10,
      inletC: Math.round(chain.inletC * 10) / 10,
      itKw: Math.round(chain.itKw * 100) / 100,
      facilityKw: Math.round(chain.facilityKw * 100) / 100,
      pue: Math.round(chain.pue * 100) / 100,
      coolingLoad: chain.itKw / (site.plant?.ups.efficiency ?? 1) / Math.max(0.1, chain.coolingLimitKw),
      powerLoad: chain.itKw / site.powerKw
    };
  const outside = outsideC(region, at);
  const itKw = siteItKw(siteId, at);
  const capacity = coolingKw(site, outside);
  const ratio = itKw / Math.max(0.1, capacity);
  const setpoint = site.kind === 'home' ? 23.5 : 22;
  const inlet =
    setpoint +
    2.5 * Math.min(1, ratio) ** 3 +
    22 * Math.max(0, ratio - 1) +
    (smoothNoise(`hall:${siteId}`, at, 40 * 60_000) - 0.5) * 0.8;
  const pue = site.pue * (1 + clamp((outside - 18) * 0.004, -0.04, 0.09));
  return {
    at,
    outsideC: Math.round(outside * 10) / 10,
    inletC: Math.round(Math.min(58, inlet) * 10) / 10,
    itKw: Math.round(itKw * 100) / 100,
    facilityKw: Math.round(itKw * pue * 100) / 100,
    pue: Math.round(pue * 100) / 100,
    coolingLoad: ratio,
    powerLoad: itKw / site.powerKw
  };
}
