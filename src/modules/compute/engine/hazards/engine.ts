import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { rng } from '@/kernel/rng';
import { vfs } from '@/kernel/vfs';
import { mirror } from '@/mirror';
import { publishHeadline } from '@/world/headlines';
import { machinePath, providerOf, PROVIDERS } from '../market/providers';
import { slaCredit } from '../market/sla';
import { facilityOf } from '../facility';
import { alert, mails, span } from '../mail';
import { interrupt, isDown, liveMachines, machineById, metaOf } from '../machines';
import { regionById } from '../regions';
import { core, dc, hazardState, isOwned } from '../state';
import { onPlan, plan, simNow, simTarget, unplan } from '../sim';
import { hazardsOn, WEATHER } from './climatology';
import { impactOf, LEVEL } from './impact';
import { liveEnd, readLive } from './live';
import { containerVolume } from '@/contracts/runtime';
import type { Hazard, Machine } from '@/contracts/compute';
import type { Id, Ms } from '@/contracts/common';
import type { HazardDraft } from './climatology';
import type { Impact } from './impact';

declare module '../sim' {
  interface Plans {
    'hazard.day': Record<string, never>;
    'hazard.begin': { regionId: string; draft: HazardDraft };
    'hazard.strike': { hazardId: Id; machineIds: Id[]; impact: Impact };
    'hazard.close': { hazardId: Id };
    'hazard.open': { hazardId: Id };
  }
}
declare module '@/kernel/bus' {
  interface WorldEvents {
    /** Planned work was announced; it has not begun. */
    'hazard.announced': Hazard;
    /** A hazard took machines down or slowed them. `damaged` means their disks are lost. */
    'hazard.struck': { hazard: Hazard; machineIds: Id[]; until: Ms; damaged: boolean };
  }
}

export const hazardById = (id: Id): Hazard | undefined => hazardState.get().items[id];

/* ---------------------------------------------------- lifecycle --------------------------------------------------- */

export function raiseHazard(input: Omit<Hazard, 'id' | 'updates'> & { update?: string }): Hazard {
  const { update, ...rest } = input;
  const at = simNow();
  const announced = rest.startsAt > at + MINUTE;
  const hazard: Hazard = {
    ...rest,
    id: newId('haz'),
    updates: [{ at, status: announced ? 'announced' : 'investigating', text: update ?? rest.detail }]
  };
  hazardState.set((s) => void (s.items[hazard.id] = hazard));
  bus.emit(announced ? 'hazard.announced' : 'hazard.started', hazard);
  if (announced) plan('hazard.open', { hazardId: hazard.id }, hazard.startsAt, `open:${hazard.id}`);
  if (hazard.endsAt) plan('hazard.close', { hazardId: hazard.id }, hazard.endsAt, `close:${hazard.id}`);
  return hazard;
}

export function updateHazard(
  id: Id,
  status: NonNullable<Hazard['updates']>[number]['status'],
  text: string
): void {
  hazardState.set((s) => {
    const updates = s.items[id]?.updates;
    if (updates && updates.at(-1)?.text !== text) updates.push({ at: simNow(), status, text });
  });
}

/** Extends a hazard while machines are still waiting for their repair. */
function prolong(id: Id, until: Ms): void {
  const hazard = hazardById(id);
  if (!hazard || (hazard.endsAt ?? 0) >= until) return;
  hazardState.set((s) => void (s.items[id].endsAt = until));
  plan('hazard.close', { hazardId: id }, until, `close:${id}`);
}

const closed = (hazard: Hazard): boolean => hazard.updates?.at(-1)?.status === 'resolved';

export function closeHazard(id: Id, text = 'The incident is resolved.'): void {
  const hazard = hazardById(id);
  if (!hazard || closed(hazard)) return;
  unplan(`close:${id}`);
  unplan(`open:${id}`);
  hazardState.set((s) => void (s.items[id].endsAt = Math.min(simNow(), s.items[id].endsAt ?? Infinity)));
  updateHazard(id, 'resolved', text);
  bus.emit('hazard.ended', hazardById(id) as Hazard);
}
onPlan('hazard.open', ({ hazardId }) => {
  const hazard = hazardById(hazardId);
  if (hazard && !closed(hazard)) bus.emit('hazard.started', hazard);
});
onPlan('hazard.close', ({ hazardId }) => closeHazard(hazardId));

/* ----------------------------------------------------- striking --------------------------------------------------- */

export function wipeVolume(machine: Machine): void {
  void vfs
    .removeVolume(machine.volume)
    .then(() => vfs.mkdir(machine.volume, '/'))
    .catch(() => undefined);
  void vfs.removeVolume(containerVolume(machine.id)).catch(() => undefined);
}

let onSiteStruck: (hazard: Hazard, siteId: Id, machineIds: Id[], impact: Impact) => void = () => undefined;
/** The data centre code decides about damage, insurance, technicians and phone calls. */
export const handleSiteStrike = (handler: typeof onSiteStruck): void => void (onSiteStruck = handler);

/** Machines go down (or slow down) because of a hazard, and come back by themselves when it is over. */
export function strike(hazardId: Id, machineIds: Id[], impact: Impact): void {
  const hazard = hazardById(hazardId);
  if (!hazard) return;
  const at = simNow();
  const until = at + impact.durationMs;
  const hit = machineIds.map(machineById).filter((m): m is Machine => !!m && m.status !== 'terminated');
  if (!hit.length) return;

  hazardState.set((s) => {
    const item = s.items[hazardId];
    item.machineIds = [...new Set([...item.machineIds, ...hit.map((m) => m.id)])];
  });
  prolong(hazardId, until);
  updateHazard(hazardId, 'identified', `${impact.reason}. Expected to last ${span(impact.durationMs)}.`);

  for (const machine of hit) {
    const status =
      impact.status === 'degraded' ? 'degraded' : hazard.kind === 'maintenance' ? 'maintenance' : 'offline';
    interrupt(machine.id, { status, reason: impact.reason, until, hazardId, derate: impact.derate });
  }
  bus.emit('hazard.struck', {
    hazard: hazardById(hazardId) as Hazard,
    machineIds: hit.map((m) => m.id),
    until,
    damaged: impact.damaged
  });

  const pods = hit.filter((m) => m.kind === 'pod');
  if (pods.length) notifyPods(hazardId, pods, impact);
  const sites = new Map<Id, Id[]>();
  for (const machine of hit)
    if (isOwned(machine))
      sites.set(machine.datacenterId, [...(sites.get(machine.datacenterId) ?? []), machine.id]);
  for (const [siteId, ids] of sites) onSiteStruck(hazardById(hazardId) as Hazard, siteId, ids, impact);
}
onPlan('hazard.strike', ({ hazardId, machineIds, impact }) => strike(hazardId, machineIds, impact));

function notifyPods(hazardId: Id, pods: Machine[], impact: Impact): void {
  const hazard = hazardById(hazardId) as Hazard;
  const region = regionById(pods[0].regionId)?.name ?? pods[0].regionId;
  for (const provider of PROVIDERS) {
    const mine = pods.filter((m) => providerOf(m) === provider);
    if (!mine.length) continue;
    if (hazard.kind !== 'maintenance')
      mails.incident(
        provider,
        { ...hazard, detail: `${impact.reason}.` },
        mine.map((m) => m.name),
        region,
        false
      );
    alert({
      from: provider,
      title:
        hazard.kind === 'maintenance'
          ? `Maintenance started: ${mine[0].name}`
          : `${mine.map((m) => m.name).join(', ')}: ${impact.status}`,
      body: `${impact.reason}. ${region}`,
      path: machinePath(mine[0]),
      group: `${provider}:hazard:${hazardId}`
    });
    if (impact.damaged)
      for (const machine of mine) {
        if (machine.networkVolumeId) continue;
        wipeVolume(machine);
        mails.dataLoss(provider, machine.name, region);
      }
  }
}

/** Called when a machine is back after an outage: closes the case once the last one has returned. */
export function hazardRecovered(hazardId: Id, machine: Machine, downMs: Ms): void {
  const hazard = hazardById(hazardId);
  if (!hazard) return;
  const waiting = hazard.machineIds.some((id) => metaOf(id)?.outageHazardId === hazardId);
  const provider = providerOf(machine);
  const creditCents = provider && hazard.kind !== 'maintenance' ? slaCredit(machine, downMs) : 0;
  if (creditCents) core.set((s) => void (s.credited[hazardId] = (s.credited[hazardId] ?? 0) + creditCents));
  if (waiting) return;
  const pods = hazard.machineIds.map(machineById).filter((m): m is Machine => m?.kind === 'pod');
  if (provider && pods.length && hazard.kind !== 'maintenance')
    mails.incident(
      provider,
      { ...hazard, endsAt: simNow() },
      pods.map((m) => m.name),
      regionById(machine.regionId)?.name ?? machine.regionId,
      true,
      creditCents
    );
  if ((hazard.endsAt ?? 0) <= simNow() + MINUTE) closeHazard(hazardId);
  else updateHazard(hazardId, 'monitoring', 'Machines are back online.');
}

/* ------------------------------------------------- weather and grid ------------------------------------------------ */

export function regionsInUse(): string[] {
  const ids = new Set<string>();
  for (const machine of liveMachines()) if (machine.kind === 'pod') ids.add(machine.regionId);
  for (const site of Object.values(dc.get().sites)) if (site.status !== 'closed') ids.add(site.regionId);
  return [...ids];
}

/** Decides which of the player's roofs a hazard reaches, now or later. */
function expose(hazard: Hazard, key: string): void {
  if (!hazard.regionId) return;
  const roofs = new Map<string, { machines: Machine[]; impact: Impact | null }>();
  for (const machine of liveMachines()) {
    if (machine.regionId !== hazard.regionId) continue;
    const place = facilityOf(machine);
    if (!place) continue;
    const roof = roofs.get(place.key) ?? {
      machines: [],
      impact: impactOf(hazard, place.facility, rng(`${core.get().seed}:impact:${key}:${place.key}`))
    };
    roof.machines.push(machine);
    roofs.set(place.key, roof);
  }
  for (const { machines, impact } of roofs.values())
    if (impact)
      plan(
        'hazard.strike',
        { hazardId: hazard.id, machineIds: machines.map((m) => m.id), impact },
        Math.max(simNow(), hazard.startsAt + impact.delayMs)
      );
}

const NEWS: Record<Hazard['severity'], number> = { minor: 0, moderate: 0, severe: 0.12, extreme: 0.4 };

function tellTheWorld(hazard: Hazard): void {
  const importance =
    NEWS[hazard.severity] *
    (['earthquake', 'hurricane', 'grid_failure', 'flood'].includes(hazard.kind) ? 1.2 : 0.8);
  if (importance < 0.1 || hazard.kind === 'cooling_failure' || hazard.kind === 'fiber_cut') return;
  const region = hazard.regionId ? regionById(hazard.regionId) : undefined;
  if (!region) return;
  publishHeadline({
    title: hazard.source === 'live' ? `${hazard.title} (${region.city})` : hazard.title,
    facts: `${hazard.detail} The area hosts data centres.${hazard.sourceUrl ? ` Source: ${hazard.sourceUrl}` : ''}`,
    kind: 'disaster',
    about: 'world',
    importance,
    url: hazard.sourceUrl,
    tags: [hazard.kind.replace('_', ' '), region.city, 'data centers'],
    at: hazard.startsAt
  });
}

function warnOwner(hazard: Hazard): void {
  if (LEVEL[hazard.severity] < 2) return;
  const site = Object.values(dc.get().sites).find(
    (s) => s.regionId === hazard.regionId && s.status === 'active'
  );
  if (site)
    alert({
      from: 'datacenter',
      title: hazard.title,
      body: hazard.detail,
      path: `/site/${site.id}`,
      group: `dc:${site.id}`
    });
}

onPlan('hazard.begin', ({ regionId, draft }) => {
  const { key, ...facts } = draft;
  if (!regionsInUse().includes(regionId)) return;
  const hazard = raiseHazard({ ...facts, regionId, machineIds: [], source: 'simulated' });
  warnOwner(hazard);
  tellTheWorld(hazard);
  expose(hazard, key);
});

/** Live feeds cover US weather and quakes everywhere. Where they answered recently, those are not invented. */
function covered(regionId: string, at: Ms): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  return simTarget() - at < 2 * HOUR && at - hazardState.get().polledAt < 12 * HOUR && !!regionById(regionId);
}

function roll(regionId: string, now: Ms): void {
  const region = regionById(regionId);
  const today = Math.floor(now / DAY);
  if (!region || (hazardState.get().rolled[regionId] ?? -1) >= today) return;
  hazardState.set((s) => void (s.rolled[regionId] = today));
  const real = covered(regionId, now);
  for (const draft of hazardsOn(core.get().seed, region, today)) {
    if (draft.startsAt < now) continue;
    if (
      real &&
      ((region.countryCode === 'US' && WEATHER.includes(draft.kind)) || draft.kind === 'earthquake')
    )
      continue;
    plan('hazard.begin', { regionId, draft }, draft.startsAt, `hazard:${draft.key}`);
  }
}

/** Keeps the daily draw going while the player depends on any region. Call after renting or opening a site. */
export function watchRegions(): void {
  const regions = regionsInUse();
  if (!regions.length) return;
  const now = simNow();
  for (const id of regions) roll(id, now);
  plan('hazard.day', {}, (Math.floor(now / DAY) + 1) * DAY, 'hazard.day');
}
onPlan('hazard.day', watchRegions);

/* ------------------------------------------------------- live ------------------------------------------------------ */

let polling = false;

/** Asks the real world (NWS, NHC, USGS through the mirror) about every region in use. */
export async function pollLive(): Promise<void> {
  if (polling) return;
  polling = true;
  try {
    for (const regionId of regionsInUse().slice(0, 12)) {
      const region = regionById(regionId);
      if (!region) continue;
      const items = await mirror.hazards(region.lat, region.lon).catch(() => []);
      const now = clock.now();
      hazardState.set((s) => void (s.polledAt = now));
      for (const item of items) {
        const key = `${regionId}:${item.id}`;
        if (hazardState.get().seen[key]) continue;
        hazardState.set((s) => void (s.seen[key] = now));
        const live = readLive(item, region);
        if (!live || liveEnd(item, live.kind) < now) continue;
        // Agencies reissue the same warning with a new id every few hours.
        const running = Object.values(hazardState.get().items).find(
          (h) => h.regionId === regionId && h.kind === live.kind && h.source === 'live' && !closed(h)
        );
        if (running && LEVEL[running.severity] >= LEVEL[live.severity]) {
          prolong(running.id, liveEnd(item, live.kind));
          updateHazard(running.id, 'monitoring', item.title);
          continue;
        }
        const hazard = raiseHazard({
          kind: live.kind,
          title: item.title,
          detail: item.detail.slice(0, 600),
          regionId,
          machineIds: [],
          severity: live.severity,
          startsAt: Math.max(item.startsAt, now - DAY),
          endsAt: Math.max(liveEnd(item, live.kind), now + HOUR),
          source: 'live',
          sourceUrl: item.url
        });
        warnOwner(hazard);
        tellTheWorld(hazard);
        expose(hazard, key);
      }
    }
  } finally {
    polling = false;
  }
}

/** Machines that are down right now, for the brief and the status page. */
export const machinesDown = (): Machine[] => liveMachines().filter((m) => isDown(m.status));
