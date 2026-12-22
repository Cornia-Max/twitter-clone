import { DAY } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { currentCompany } from '@/world/company';

import { dailyUse, dayKey, inUnit, usedBetween } from './home';
import { homeAccount, isUtility, local, meter } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { Household } from './home';
import type { Account, Dwelling } from './state';

export function household(dwelling: Dwelling | null = local.get().dwelling): Household | undefined {
  if (!dwelling) return undefined;
  return {
    seed: dwelling.id,
    place: dwelling.place,
    seen: local.get().weather,
    gas: !!homeAccount('gas'),
    atHome: !!currentCompany() && !local.get().premises.length
  };
}

/** Reads the servers at home. What they used since the last look is spread over the days in between. */
export function readServers(at: Ms): void {
  const center = tryService('datacenter');
  if (!center) return;
  const seen = meter.get();
  const nodes: Record<Id, number> = {};
  let own = 0;
  let elsewhere = 0;
  for (const site of center.sites().filter(({ kind }) => kind === 'home'))
    for (const node of center.nodes(site.id)) {
      nodes[node.id] = node.energyKwh;
      const used = Math.max(0, node.energyKwh - (seen.nodes[node.id] ?? 0));
      // The site's own monthly bill already charges its electricity: that circuit has a meter of its own.
      if (site.kwhCents > 0) elsewhere += used;
      else own += used;
    }
  if (at - seen.at < DAY / 24 && Object.keys(nodes).length === Object.keys(seen.nodes).length) return;
  const from = seen.at && seen.at < at ? seen.at : at;
  const days = Math.max(1, Math.floor(at / DAY) - Math.floor(from / DAY) + 1);
  meter.set((s) => {
    s.at = at;
    s.nodes = nodes;
    for (let i = 0; i < days; i++) {
      const key = dayKey(at - i * DAY);
      if (own) s.days[key] = (s.days[key] ?? 0) + own / days;
      if (elsewhere) s.elsewhere[key] = (s.elsewhere[key] ?? 0) + elsewhere / days;
    }
  });
}

const between = (days: Record<string, number>, from: Ms, to: Ms): number => {
  const [first, last] = [dayKey(from), dayKey(to)];
  return Object.entries(days).reduce((sum, [day, kwh]) => sum + (day >= first && day < last ? kwh : 0), 0);
};
/** kWh of servers on the household's meter. */
export const serversBetween = (from: Ms, to: Ms): number => between(meter.get().days, from, to);

export function homeEnergy(from: Ms, to: Ms): number {
  const home = household();
  return (
    (home ? usedBetween(home, 'electricity', from, to) : 0) +
    serversBetween(from, to) +
    between(meter.get().elsewhere, from, to)
  );
}

/** What the meter of an account counted, in its own unit, servers included. */
export function measured(
  account: Account,
  unit: string,
  from: Ms,
  to: Ms,
  kind = account.kind
): { quantity: number; servers: number; peakShare: number } {
  const home = household();
  if (!home || !isUtility(kind)) return { quantity: 0, servers: 0, peakShare: 0 };
  const base = inUnit(usedBetween(home, kind, from, to), kind, unit);
  const servers = kind === 'electricity' ? serversBetween(from, to) : 0;
  const quantity = Math.round((base + servers) * 100) / 100;
  // Evenings are busy at home; servers run around the clock, five hours of twenty-four.
  const evening = rng(`${account.id}:peak:${from}`).float(0.29, 0.37);
  return { quantity, servers, peakShare: quantity ? (base * evening + servers * (5 / 24)) / quantity : 0 };
}

/** kWh a day the home normally uses, and what it used lately. */
export function appetite(at: Ms): { usual: number; lately: number } {
  const home = household();
  if (!home) return { usual: 0, lately: 0 };
  const from = at - 7 * DAY;
  let usual = 0;
  for (let i = 0; i < 7; i++) usual += dailyUse(home, 'electricity', from + i * DAY);
  return { usual: usual / 7, lately: homeEnergy(from, at) / 7 };
}
