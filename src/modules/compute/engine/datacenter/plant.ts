import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import { provide } from '@/kernel/services';
import { nextRenewal } from '@/world/money';
import { alert, span } from '../mail';
import { isUp, metaOf, ownedNodes, setStatus } from '../machines';
import { smoothNoise } from '../market/offers';
import { loadAt, serverWatts, statusAt } from '../power';
import { hazardState, dc } from '../state';
import { onFlow, onPlan, onWatch, plan, simNow, sync, unplan } from '../sim';
import { settleHealth } from './health';
import {
  BROWNOUT,
  chainAt,
  coolingLimit,
  endurance,
  feederAfter,
  heardAt,
  meterKw,
  SHUTDOWN_C,
  soundPower,
  sunAt,
  sunYear,
  tripAfter,
  upsAfter
} from './physics';
import { closePlantSite, patchSite, readySite, siteById } from './sites';
import { count, emptyCount, linesFor } from './tariff';
import type { Feeder, HallsService, Plant, PlantEvent, PowerChain, Site } from '@/contracts/compute';
import type { Load } from './physics';
import type { MeterCount } from './tariff';
import type { Id, Ms } from '@/contracts/common';

/*
 * Keeps the halls of the player in step with physics. The state only changes when something crosses a limit; the next
 * crossing is computed ahead and becomes one plan of the simulation, so months pass in a handful of steps.
 */

declare module '../sim' {
  interface Plans {
    'plant.look': { siteId: Id };
    'plant.dark': { siteId: Id };
    'plant.back': { feederId: Id };
  }
}

interface Overload {
  /** 1 is a trip. Grows with every minute above the rating. */
  worn: number;
  /** Load as a share of the rating since `at`. */
  share: number;
  at: Ms;
}

export const plants = createSlice(
  'compute_plant',
  () => ({
    /** By site: the state of what can trip or stop. */
    state: {} as Record<
      Id,
      {
        speed: number;
        shut?: boolean;
        /** Compressors and servers restart only after things have cooled down. */
        coolUntil?: Ms;
        upsTripped?: Ms;
        racks: Record<number, Ms>;
        worn: Record<string, Overload>;
        /** Without the street: how it is fed until when. */
        dark?: { since: Ms; source: PowerChain['source'] };
        sagging?: boolean;
        signature: string;
      }
    >,
    outages: {} as Record<Id, { from: Ms; until: Ms; cause: string }>,
    meter: {} as Record<Id, MeterCount>,
    /** Highest demand of earlier months, newest first. */
    before: {} as Record<Id, number[]>,
    events: [] as PlantEvent[]
  }),
  { compact: (s) => ({ ...s, events: s.events.slice(-300) }) }
);
type State = ReturnType<typeof plants.get>['state'][string];
const fresh = (): State => ({ speed: 1, racks: {}, worn: {}, signature: '' });
const stateOf = (id: Id): State => plants.get().state[id] ?? fresh();
const editState = (id: Id, recipe: (state: State) => void): void =>
  plants.set((s) => recipe((s.state[id] ??= fresh())));

const HOT = 'Too warm: clocks reduced';
const CAPPED = 'Power limit: clocks reduced';
const SHUT = 'Thermal shutdown';
const DARK = 'No power in the hall';
const breakerOf = (rack: number): string => `Breaker of rack ${rack} tripped`;
const UPS = 'UPS overloaded and tripped';
const OURS = [HOT, CAPPED, SHUT, DARK, UPS];
const isOurs = (reason = ''): boolean => OURS.includes(reason) || reason.startsWith('Breaker of rack');

export const plantSites = (): Site[] =>
  Object.values(dc.get().sites).filter((site) => site.plant && site.status !== 'closed');

function tell(site: Site, kind: PlantEvent['kind'], text: string, at: Ms, loud = true): void {
  const event: PlantEvent = { at, siteId: site.id, kind, text };
  plants.set((s) => void s.events.push(event));
  bus.emit('plant.event', event);
  if (loud)
    alert({
      from: 'datacenter',
      title: `${site.name}: ${text}`,
      body: kind === 'tripped' ? 'Lower the load, then put the breaker back.' : '',
      path: `/site/${site.id}/power`,
      group: `plant:${site.id}`
    });
}

/* ------------------------------------------------------ measuring ------------------------------------------------ */

/** Outside temperature at the building itself: the real mean of the day where it was seen, the season elsewhere. */
export function plantOutsideC(plant: Plant, regionId: string, at: Ms): number {
  const { meanC, swingC, seen } = plant.climate;
  const known = seen[new Date(at).toISOString().slice(0, 10)];
  const south = plant.lat < 0 ? -1 : 1;
  const season = -Math.cos((2 * Math.PI * (at / DAY - 20)) / 365.25) * south;
  const weather = (smoothNoise(`weather:${plant.holdingId}`, at, 3.5 * DAY) - 0.5) * (meanC > 24 ? 4 : 9);
  const hour = (((at / HOUR + plant.lon / 15) % 24) + 24) % 24;
  const daily = Math.cos((2 * Math.PI * (hour - 15.5)) / 24) * (meanC > 24 ? 4 : 5);
  let extra = 0;
  if (known === undefined)
    for (const h of Object.values(hazardState.get().items))
      if (h.regionId === regionId && h.startsAt <= at && (h.endsAt ?? Infinity) > at) {
        if (h.kind === 'heatwave') extra = Math.max(extra, h.severity === 'minor' ? 4 : 8);
        if (h.kind === 'winter_storm') extra = Math.min(extra, -7);
      }
  return (known ?? meanC + swingC * season + weather + extra) + daily;
}

/** What the racks would draw at full speed right now, by rack. */
export function loadOf(site: Site, at: Ms, past = false): Load {
  const plant = site.plant as Plant;
  const racks = new Map<number, Load['racks'][number]>();
  const { racks: tripped } = stateOf(site.id);
  let fullKw = 0;
  let idleKw = 0;
  for (const node of ownedNodes(site.id)) {
    // A server that a breaker or the heat took down still counts for the question whether it could come back.
    const status = past ? statusAt(node.id, at) : node.status;
    const held = !past && node.status === 'offline' && isOurs(node.statusReason);
    if (!status || (!isUp(status) && !held)) continue;
    const full = serverWatts(node, loadAt(node.id, at).util) / 1000;
    const idle = Math.min(full, serverWatts(node, 0) / 1000);
    const row = racks.get(node.rack) ?? {
      rack: node.rack,
      fullKw: 0,
      idleKw: 0,
      trippedAt: past ? undefined : tripped[node.rack]
    };
    row.fullKw += full;
    row.idleKw += idle;
    racks.set(node.rack, row);
    fullKw += full;
    idleKw += idle;
  }
  return {
    fullKw,
    idleKw,
    racks: [...racks.values()].sort((a, b) => a.rack - b.rack),
    rackKw: site.rackKw,
    tenantsKw: plant.tenants.reduce((sum, t) => sum + t.kw * 0.72, 0)
  };
}

/** Other halls of the player that hang on the same line. */
const alsoOnLine = (site: Site, at: Ms): number =>
  plantSites()
    .filter(
      (o) => o.id !== site.id && o.status !== 'building' && o.plant?.feeder.id === site.plant?.feeder.id
    )
    .reduce((sum, o) => {
      const plant = o.plant as Plant;
      return sum + chainAt(plant, loadOf(o, at), at, plantOutsideC(plant, o.regionId, at)).facilityKw;
    }, 0);

export function chainOf(siteId: Id, at: Ms = clock.now()): PowerChain | undefined {
  const site = siteById(siteId);
  if (!site?.plant) return undefined;
  const past = at < simNow() - MINUTE;
  const state = stateOf(siteId);
  const outside = plantOutsideC(site.plant, site.regionId, at);
  const chain = chainAt(site.plant, loadOf(site, at, past), at, outside, {
    source: past ? 'grid' : (state.dark?.source ?? 'grid'),
    upsTripped: !past && !!state.upsTripped,
    alsoKw: alsoOnLine(site, at)
  });
  return past ? chain : { ...chain, tripsAt: nextTrip(siteId)?.at };
}

/* ------------------------------------------------------ overloads ------------------------------------------------ */

const lasts = (key: string, share: number): Ms =>
  key === 'ups' ? upsAfter(share) : key === 'feeder' ? feederAfter(share) : tripAfter(share);

/** What an overload has used up by an instant. Below the rating it cools down again. */
function wear(load: Overload | undefined, key: string, at: Ms): number {
  if (!load) return 0;
  const spent = lasts(key, load.share);
  if (spent === Infinity) return Math.max(0, load.worn - (at - load.at) / (30 * MINUTE));
  return load.worn + (at - load.at) / spent;
}

function nextTrip(siteId: Id): { key: string; at: Ms } | undefined {
  let first: { key: string; at: Ms } | undefined;
  for (const [key, load] of Object.entries(stateOf(siteId).worn)) {
    const spent = lasts(key, load.share);
    if (spent === Infinity) continue;
    const at = load.at + (1 - load.worn) * spent;
    if (!first || at < first.at) first = { key, at };
  }
  return first;
}

/* ------------------------------------------------------- settling ------------------------------------------------- */

const signatureOf = (site: Site): string => {
  const plant = site.plant as Plant;
  const load = loadOf(site, simNow());
  return [
    load.racks.map((r) => `${r.rack}:${r.fullKw.toFixed(1)}`).join(),
    load.tenantsKw,
    plant.capKw,
    plant.curtail?.kw,
    plant.contractKw,
    plant.cooling.units,
    plant.ups.units,
    plant.transformerKva,
    plant.feeder.limitKw,
    site.rackKw,
    site.status
  ].join('|');
};

/** Sets every server to the speed the hall allows. */
function applySpeed(site: Site, chain: PowerChain, at: Ms): void {
  const state = stateOf(site.id);
  const shut = chain.speed === 0 || (state.coolUntil ?? 0) > at;
  const dark = chain.source === 'none';
  for (const node of ownedNodes(site.id)) {
    const down = dark
      ? DARK
      : state.upsTripped
        ? UPS
        : state.racks[node.rack]
          ? breakerOf(node.rack)
          : shut
            ? SHUT
            : undefined;
    const mine = isOurs(node.statusReason);
    if (down) {
      if (isUp(node.status) || (node.status === 'offline' && mine && node.statusReason !== down))
        setStatus(node.id, 'offline', down, { resume: 'running' });
      continue;
    }
    if (node.status === 'offline' && mine) settleHealth(node.id);
    const now = ownedNodes(site.id).find(({ id }) => id === node.id);
    if (!now || !isUp(now.status)) continue;
    const limited = now.status === 'degraded' && isOurs(now.statusReason);
    if (chain.speed >= 0.995) {
      if (limited) settleHealth(node.id);
      continue;
    }
    const derate = metaOf(node.id)?.derate ?? 1;
    // A dead fan already holds it further down.
    if (now.status === 'degraded' && !limited && derate <= chain.speed) continue;
    if (limited && Math.abs(derate - chain.speed) < 0.02) continue;
    setStatus(node.id, 'degraded', chain.because === 'heat' ? HOT : CAPPED, { derate: chain.speed });
  }
  const before = state.speed;
  editState(site.id, (s) => {
    s.speed = shut ? 0 : chain.speed;
    s.shut = shut;
    if (chain.speed === 0) s.coolUntil = at + 45 * MINUTE;
  });
  if (shut && before > 0) tell(site, 'shutdown', `servers switched off at ${Math.round(SHUTDOWN_C)} °C`, at);
  else if (!shut && chain.speed < 0.98 && before >= 0.98 && chain.because === 'heat')
    tell(
      site,
      'throttled',
      `${chain.inletC.toFixed(0)} °C at the racks, cards run at ${Math.round(chain.speed * 100)}%`,
      at
    );
  else if (!shut && chain.speed >= 0.98 && before < 0.98)
    tell(site, 'cooled', 'servers back at full speed', at, false);
}

function judge(siteId: Id): void {
  const site = siteById(siteId);
  if (!site?.plant || site.status === 'closed' || site.status === 'building') return;
  const at = simNow();
  if (site.plant.curtail && site.plant.curtail.until <= at)
    patchSite(siteId, (s) => void delete s.plant?.curtail);
  const due = nextTrip(siteId);
  if (due && due.at <= at + 1000) trip(siteId, due.key, at);
  const chain = chainOf(siteId, at);
  if (!chain) return;
  const now = siteById(siteId) as Site;

  editState(siteId, (state) => {
    const loads: [string, number][] = [
      ...chain.racks
        .filter((r) => !r.trippedAt)
        .map((r): [string, number] => [`rack:${r.rack}`, r.kw / r.limitKw]),
      ...chain.stages
        .filter(({ id, state: s }) => s !== 'off' && (id === 'ups' || id === 'transformer'))
        .map(({ id, load, limit }): [string, number] => [id, load / limit]),
      ...(chain.source === 'grid' ? [['feeder', chain.street.share] as [string, number]] : [])
    ];
    for (const key of Object.keys(state.worn)) if (!loads.some(([k]) => k === key)) delete state.worn[key];
    for (const [key, share] of loads) {
      const worn = wear(state.worn[key], key, at);
      if (share > 1.02 || worn > 0) state.worn[key] = { worn: Math.min(0.999, worn), share, at };
      else delete state.worn[key];
    }
    state.signature = signatureOf(now);
  });
  applySpeed(now, chain, at);

  const sagging = chain.source === 'grid' && chain.street.voltage < BROWNOUT;
  if (sagging !== !!stateOf(siteId).sagging) {
    editState(siteId, (state) => void (state.sagging = sagging));
    tell(
      now,
      sagging ? 'sagging' : 'steady',
      sagging
        ? `the voltage in the street fell to ${Math.round(chain.street.voltage * 100)}%`
        : 'the voltage in the street is normal again',
      at,
      sagging
    );
    bus.emit('feeder.state', {
      feeder: site.plant.feeder,
      state: sagging ? 'sagging' : 'steady',
      at,
      siteId,
      cause: sagging ? 'more load than the line carries' : undefined
    });
  }
  lookAhead(siteId, chain, at);
}

/** The next instant at which anything here can change by itself: a trip, or an hour that crosses a limit. */
function lookAhead(siteId: Id, chain: PowerChain, at: Ms): void {
  const site = siteById(siteId) as Site;
  const plant = site.plant as Plant;
  const load = loadOf(site, at);
  const key = (c: PowerChain): string =>
    `${Math.round(c.speed * 25)}:${c.street.voltage < BROWNOUT}:${Math.round(Math.max(1, c.street.share) * 20)}:${c.stages.map((s) => s.state === 'over').join()}`;
  const present = key(chain);
  let next = at + 6 * HOUR;
  for (let hour = (Math.floor(at / HOUR) + 1) * HOUR; hour < next; hour += HOUR) {
    const then = chainAt(plant, load, hour, plantOutsideC(plant, site.regionId, hour), {
      source: chain.source,
      upsTripped: !!stateOf(siteId).upsTripped,
      alsoKw: alsoOnLine(site, at)
    });
    if (key(then) !== present) {
      next = hour;
      break;
    }
  }
  const { coolUntil = 0 } = stateOf(siteId);
  if (coolUntil > at) next = Math.min(next, coolUntil);
  if (plant.curtail) next = Math.min(next, plant.curtail.until);
  const due = nextTrip(siteId);
  if (due) next = Math.min(next, due.at);
  // An empty hall has nothing to look after.
  if (!load.fullKw && !load.tenantsKw && !due) return unplan(`plant:${siteId}`);
  plan('plant.look', { siteId }, Math.max(at + 1000, next), `plant:${siteId}`);
}

onPlan('plant.look', ({ siteId }) => judge(siteId));
/** Whatever starts, stops or moves changes the load; then the hall is looked at again at once. */
onWatch((from) => {
  for (const site of plantSites()) {
    if (site.status === 'building') continue;
    if (signatureOf(site) !== stateOf(site.id).signature) return { at: from, run: () => judge(site.id) };
  }
  return null;
});

function trip(siteId: Id, key: string, at: Ms): void {
  const site = siteById(siteId) as Site;
  editState(siteId, (state) => {
    delete state.worn[key];
    if (key === 'ups' || key === 'transformer') state.upsTripped = at;
    if (key.startsWith('rack:')) state.racks[Number(key.slice(5))] = at;
  });
  if (key === 'feeder') {
    const feeder = (site.plant as Plant).feeder;
    failFeeder(feeder, {
      cause: 'the line was overloaded and switched itself off',
      hours: rng(`${feeder.id}:${at}`).float(1.6, 5.5),
      at,
      siteId
    });
    return;
  }
  tell(
    site,
    'tripped',
    key.startsWith('rack:')
      ? `the breaker of rack ${key.slice(5)} tripped`
      : key === 'ups'
        ? 'the UPS shut down after an overload'
        : 'the main breaker at the transformer tripped',
    at
  );
}

export function resetBreaker(siteId: Id, what: 'ups' | 'main' | number): { ok: boolean; message?: string } {
  sync();
  const site = siteById(siteId);
  if (!site?.plant) return { ok: false, message: 'Site not found.' };
  const state = stateOf(siteId);
  const at = simNow();
  const wasTripped = typeof what === 'number' ? state.racks[what] : state.upsTripped;
  if (!wasTripped) return { ok: false, message: 'This breaker is closed.' };
  const load = loadOf(site, at);
  const share =
    typeof what === 'number'
      ? (load.racks.find((r) => r.rack === what)?.idleKw ?? 0) / site.rackKw
      : (load.idleKw + load.tenantsKw) / (site.plant.ups.units * site.plant.ups.unitKw);
  if (share > 1)
    return {
      ok: false,
      message: 'Even idle, these servers need more than the breaker carries. Move some of them first.'
    };
  editState(siteId, (s) => {
    if (typeof what === 'number') delete s.racks[what];
    else delete s.upsTripped;
    s.signature = '';
  });
  tell(
    site,
    'reset',
    typeof what === 'number' ? `rack ${what} has power again` : 'the hall has power again',
    at,
    false
  );
  sync();
  return { ok: true };
}

/* ---------------------------------------------------- the line fails ---------------------------------------------- */

export function failFeeder(
  feeder: Feeder,
  { cause, hours, at = simNow(), siteId }: { cause: string; hours: number; at?: Ms; siteId?: Id }
): void {
  const running = plants.get().outages[feeder.id];
  const until = at + hours * HOUR;
  if (running && running.until >= until) return;
  plants.set((s) => void (s.outages[feeder.id] = { from: running?.from ?? at, until, cause }));
  plan('plant.back', { feederId: feeder.id }, until, `feeder:${feeder.id}`);
  if (running) return;
  for (const site of plantSites()) if (site.plant?.feeder.id === feeder.id) lose(site, at);
  bus.emit('feeder.state', { feeder, state: 'failed', at, cause, hours, siteId });
}

/** The utility opens the switch at one meter. Neighbours keep their power, and a second line does not help. */
const meterOf = (siteId: Id): Id => `meter:${siteId}`;
export function cutOff(
  siteId: Id,
  { by, hours, at = simNow() }: { by: string; hours: number; at?: Ms }
): void {
  const site = siteById(siteId);
  if (!site?.plant || site.status === 'closed') return;
  const id = meterOf(siteId);
  const running = plants.get().outages[id];
  const until = Math.max(running?.until ?? 0, at + hours * HOUR);
  plants.set(
    (s) => void (s.outages[id] = { from: running?.from ?? at, until, cause: `disconnected by ${by}` })
  );
  plan('plant.back', { feederId: id }, until, `feeder:${id}`);
  if (!running && !stateOf(siteId).dark) lose(site, at, by);
}

function lose(site: Site, at: Ms, by?: string): void {
  const plant = site.plant as Plant;
  if (site.status === 'building') return;
  const why = by ? `${by} disconnected the hall` : 'the street is dark';
  if (plant.secondFeeder && !by) {
    tell(site, 'dark', 'one of two feeds failed, the other one carries the hall', at);
    return;
  }
  const chain = chainOf(site.id, at) as PowerChain;
  const { batteryMs, generators, generatorMs } = endurance(plant, chain.itKw * chain.pue, site.upsMinutes);
  // One start in sixty fails even with monthly tests.
  const starts = generators && !rng(`${site.id}:start:${at}`).chance(1 / 60) && batteryMs > 15_000;
  editState(site.id, (s) => {
    s.dark = { since: at, source: starts ? 'generators' : batteryMs > 0 ? 'batteries' : 'none' };
    s.signature = '';
  });
  tell(
    site,
    'dark',
    starts
      ? `${why}, the generators are running`
      : generators
        ? `the generators did not start, the batteries last ${span(batteryMs)}`
        : batteryMs > 0
          ? `${why}, the batteries last ${span(batteryMs)}`
          : `${why} and it is dark inside`,
    at
  );
  const end = starts ? at + batteryMs + generatorMs : at + batteryMs;
  if (end !== Infinity) plan('plant.dark', { siteId: site.id }, end, `dark:${site.id}`);
}
onPlan('plant.dark', ({ siteId }, at) => {
  const site = siteById(siteId);
  const state = stateOf(siteId);
  if (!site?.plant || !state.dark) return;
  const engines = state.dark.source === 'generators';
  editState(siteId, (s) => {
    if (s.dark) s.dark.source = 'none';
    s.signature = '';
  });
  tell(site, 'dark', engines ? 'the generators ran out of diesel' : 'the batteries are empty', at);
});
onPlan('plant.back', ({ feederId }, at) => {
  const outage = plants.get().outages[feederId];
  if (!outage) return;
  plants.set((s) => void delete s.outages[feederId]);
  const { outages } = plants.get();
  const sites = plantSites().filter(
    (site) => site.plant?.feeder.id === feederId || meterOf(site.id) === feederId
  );
  for (const site of sites) {
    // Dark for the other reason still.
    if (outages[meterOf(site.id)] || (outages[site.plant?.feeder.id ?? ''] && !site.plant?.secondFeeder))
      continue;
    unplan(`dark:${site.id}`);
    if (!stateOf(site.id).dark) continue;
    editState(site.id, (s) => {
      delete s.dark;
      delete s.worn.feeder;
      s.signature = '';
    });
    tell(site, 'powered', 'power from the street is back', at);
  }
  if (feederId.startsWith('meter:')) return;
  const feeder = sites[0]?.plant?.feeder;
  if (feeder) bus.emit('feeder.state', { feeder, state: 'back', at });
});

/* ------------------------------------------------------- metering ------------------------------------------------- */

onFlow((from, to) => {
  const sites = plantSites().filter((site) => site.status !== 'building');
  if (!sites.length) return;
  const counted = sites.map((site) => {
    const plant = site.plant as Plant;
    const { speed, dark, upsTripped } = stateOf(site.id);
    const load = loadOf(site, from);
    const live = load.racks.filter((r) => !r.trippedAt);
    const it =
      dark?.source === 'none' || upsTripped
        ? 0
        : live.reduce((sum, r) => sum + (speed ? r.idleKw + (r.fullKw - r.idleKw) * speed : 0), 0) +
          load.tenantsKw;
    const tariff = plant.tariff;
    const meter = structuredClone(plants.get().meter[site.id] ?? emptyCount(tariff.bands.length));
    if (!dark)
      count(meter, tariff, plant.lon, from, to, (at) => {
        const { total } = meterKw(plant, it, plantOutsideC(plant, site.regionId, at));
        return Math.max(0, total - plant.solarKwp * sunAt(plant.lat, plant.lon, at));
      });
    if (plant.cooling.kind === 'evaporative')
      meter.waterM3 += ((it / plant.ups.efficiency) * 1.8 * ((to - from) / HOUR)) / 1000;
    return { id: site.id, meter };
  });
  plants.set((s) => {
    for (const { id, meter } of counted) s.meter[id] = meter;
  });
});

export function meterLines(siteId: Id, months: number): { label: string; amount: number }[] {
  const plant = siteById(siteId)?.plant;
  const meter = plants.get().meter[siteId];
  if (!plant || !meter) return [];
  const lines = linesFor(
    plant.tariff,
    meter,
    plant.powerFactor,
    Math.max(0, ...(plants.get().before[siteId] ?? [])),
    months
  );
  if (meter.waterM3 >= 1)
    lines.push({
      label: `Cooling water, ${Math.round(meter.waterM3).toLocaleString('en-US')} m\u00b3`,
      amount: meter.waterM3 * (plant.tariff.waterM3 ?? 3)
    });
  return lines;
}
/** Starts a new month on the meter. */
export const turnMeter = (siteId: Id): void =>
  plants.set((s) => {
    const meter = s.meter[siteId];
    if (!meter) return;
    s.before[siteId] = [meter.mostKw, ...(s.before[siteId] ?? [])].slice(0, 5);
    s.meter[siteId] = emptyCount(meter.kwh.length);
  });

/* ------------------------------------------------------- service -------------------------------------------------- */

export const halls: HallsService = {
  adopt: (site) => {
    sync();
    const full: Site = {
      ...site,
      milestones: [],
      insurance: null,
      preventive: null,
      upgrades: [],
      nextBillAt: nextRenewal(Math.max(site.readyAt, simNow()), 'month')
    };
    dc.set((s) => void (s.sites[site.id] = full));
    bus.emit('datacenter.site', { site: full, event: 'signed' });
    return full;
  },
  adjust: (siteId, change) => {
    sync();
    patchSite(siteId, change);
    editState(siteId, (s) => void (s.signature = ''));
    sync();
  },
  open: (siteId, at = simNow()) => {
    sync();
    readySite(siteId, at);
  },
  close: (siteId) => {
    sync();
    unplan(`plant:${siteId}`);
    unplan(`dark:${siteId}`);
    closePlantSite(siteId);
  },
  chain: chainOf,
  reset: resetBreaker,
  setCap: (siteId, kw) => halls.adjust(siteId, (site) => void (site.plant && (site.plant.capKw = kw))),
  meter: (siteId) => {
    const meter = plants.get().meter[siteId];
    return (
      meter && {
        peakKw: meter.mostKw,
        kwh: meter.kwh.reduce((a, b) => a + b, 0),
        lines: meterLines(siteId, 1)
      }
    );
  },
  fail: (feeder, { cause, hours, at }) => {
    sync();
    failFeeder(feeder, { cause, hours, at });
    sync();
  },
  cutOff: (siteId, input) => {
    sync();
    cutOff(siteId, input);
    sync();
  },
  outageOf: (feederId) => plants.get().outages[feederId],
  events: (siteId) => plants.get().events.filter((e) => e.siteId === siteId),
  estimate: (plant, itKw) => {
    const { meanC, swingC } = plant.climate;
    const hottestC = meanC + swingC + (meanC > 24 ? 5 : 9);
    const hot = meterKw(plant, itKw, hottestC);
    const power = soundPower(plant, itKw / plant.ups.efficiency);
    return {
      hottestC,
      meterKw: hot.total,
      coolingLimitKw: coolingLimit(plant, hottestC),
      pue:
        (meterKw(plant, itKw, meanC + swingC * 0.7).total +
          meterKw(plant, itKw, meanC - swingC * 0.7).total) /
        2 /
        itKw,
      homesDb: heardAt(power, plant.acoustics.homesM),
      boundaryDb: heardAt(power, plant.acoustics.boundaryM),
      waterM3Day:
        plant.cooling.kind === 'evaporative' ? ((itKw / plant.ups.efficiency) * 1.8 * 24) / 1000 : 0,
      sunHours: sunYear(plant.lat)
    };
  }
};
provide('halls', halls);
