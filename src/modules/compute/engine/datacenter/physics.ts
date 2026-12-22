import { clamp } from '@/kernel/rng';
import { HOUR, MINUTE } from '@/kernel/clock';
import type { Plant, PowerChain, PowerStage } from '@/contracts/compute';
import type { Ms } from '@/contracts/common';

/*
 * How watts travel from the street to the racks and back out as heat. Pure functions of the load, the weather and the
 * hour, so any instant can be computed on its own: nothing ticks, and an absence gives what watching would have given.
 */

/* ------------------------------------------------------- heat ---------------------------------------------------- */

export const THROTTLE_C = 35;
export const SHUTDOWN_C = 43;
/** Slowest clocks a card falls back to before it switches itself off. */
const SLOWEST = 0.5;

/** Heat every cooling unit still carries away on a day hotter than it was sized for. */
const HOT_DAY = { air: 0.018, evaporative: 0.01, liquid: 0.006 };
export function coolingLimit({ cooling }: Pick<Plant, 'cooling'>, outsideC: number): number {
  const lost = clamp((outsideC - cooling.designC) * HOT_DAY[cooling.kind], 0, 0.5);
  return cooling.units * cooling.unitKw * (1 - lost);
}

/** Heat moved per kilowatt of fans, pumps and compressors. Cold air does most of the work for free. */
export function coefficient(kind: Plant['cooling']['kind'], outsideC: number): number {
  if (kind === 'air') return clamp(6.3 - 0.08 * outsideC, 2.2, 6.5) + clamp((12 - outsideC) * 0.6, 0, 5);
  if (kind === 'evaporative') return clamp(18 - 0.18 * outsideC, 8, 18);
  return clamp(22 - 0.28 * outsideC, 8, 22);
}

/** Air in front of the servers. Above the capacity every percent too much is a fifth of a degree. */
export const inletAt = (setpointC: number, ratio: number): number =>
  Math.min(58, setpointC + 2.5 * Math.min(1, ratio) ** 3 + 22 * Math.max(0, ratio - 1));

/** What cards do about warm air: full speed up to 35 °C, half speed at 43 °C, then off. */
export const speedAt = (inletC: number): number =>
  inletC <= THROTTLE_C
    ? 1
    : inletC >= SHUTDOWN_C
      ? 0
      : 1 - ((inletC - THROTTLE_C) / (SHUTDOWN_C - THROTTLE_C)) * (1 - SLOWEST);

/**
 * Slower cards make less heat, which lets the air cool down: where the two meet. `heat(speed)` is what has to be carried
 * away. 0 when even the slowest clocks are too hot.
 */
export function settleSpeed(heat: (speed: number) => number, limitKw: number, setpointC: number): number {
  const wanted = (speed: number): number => speedAt(inletAt(setpointC, heat(speed) / Math.max(0.1, limitKw)));
  if (wanted(1) === 1) return 1;
  if (wanted(SLOWEST) === 0) return 0;
  let low = SLOWEST;
  let high = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (low + high) / 2;
    if (wanted(mid) >= mid) low = mid;
    else high = mid;
  }
  return low;
}

/* ------------------------------------------------------ breakers -------------------------------------------------- */

/**
 * Time a thermal magnetic breaker (and a cable, and a transformer) stands a load of `share` of its rating: two hours at
 * 135 %, nine minutes at 200 %. Up to 105 % it holds for good.
 */
export function tripAfter(share: number, at135: Ms = 2 * HOUR): Ms {
  if (share <= 1.05) return Infinity;
  return Math.max(200, at135 * (0.8225 / (share * share - 1)) ** 2);
}
/** Power electronics are less patient: ten minutes at 125 %, two at 150 %. */
export const upsAfter = (share: number): Ms =>
  share <= 1.02 ? Infinity : Math.max(200, 10 * MINUTE * (0.5625 / (share * share - 1)) ** 2);
/** A street line above its rating: two hours at 110 %, under half an hour at 120 %. */
export const feederAfter = (share: number): Ms =>
  share <= 1.02 ? Infinity : Math.max(30_000, 2 * HOUR * (0.21 / (share * share - 1)) ** 2);

/** At its rating a line loses five percent of the voltage on the way; beyond it sags quickly. */
export const voltageAt = (share: number): number =>
  clamp(1 - 0.05 * Math.min(1, share) - 0.4 * Math.max(0, share - 1), 0.6, 1);
/** Below this lights dim, compressors stall and shops send people home. */
export const BROWNOUT = 0.93;

/* ------------------------------------------------------ the street ------------------------------------------------ */

/** Demand of homes and shops over the day, share of the evening peak. */
const DAY_SHAPE = [
  0.56, 0.52, 0.5, 0.49, 0.5, 0.54, 0.62, 0.7, 0.75, 0.78, 0.8, 0.82, 0.83, 0.84, 0.85, 0.87, 0.9, 0.95, 0.99,
  1, 0.97, 0.88, 0.76, 0.64
];
export const localHour = (at: Ms, lon: number): number => (((at / HOUR + lon / 15) % 24) + 24) % 24;
export const isWeekend = (at: Ms, lon: number): boolean =>
  [0, 6].includes(new Date(at + (lon / 15) * HOUR).getUTCDay());

export function othersAt(
  { feeder, climate, lon }: Pick<Plant, 'feeder' | 'climate' | 'lon'>,
  at: Ms,
  outsideC: number
): number {
  const hour = localHour(at, lon);
  const from = Math.floor(hour);
  const shape = DAY_SHAPE[from] + (DAY_SHAPE[(from + 1) % 24] - DAY_SHAPE[from]) * (hour - from);
  const hot = climate.meanC + climate.swingC + 3;
  // Air conditioning: nothing at 18 °C, all of it on the hottest evenings, and more in a heat wave.
  const heat = clamp((outsideC - 18) / Math.max(4, hot - 18), 0, 1.35);
  return feeder.othersKw * shape * (0.68 + 0.32 * heat) * (isWeekend(at, lon) ? 0.9 : 1);
}

/* -------------------------------------------------------- sun ----------------------------------------------------- */

/** Output of panels as a share of their rating: height of the sun at that latitude, day and hour, average clouds. */
export function sunAt(lat: number, lon: number, at: Ms): number {
  const day = (at / 86_400_000) % 365.2425;
  const tilt = (-23.44 * Math.cos((2 * Math.PI * (day + 11)) / 365.2425) * Math.PI) / 180;
  const angle = ((localHour(at, lon) - 12) * 15 * Math.PI) / 180;
  const phi = (lat * Math.PI) / 180;
  const height = Math.sin(phi) * Math.sin(tilt) + Math.cos(phi) * Math.cos(tilt) * Math.cos(angle);
  if (height <= 0) return 0;
  // Dry belts around 25° are clearer than the equator and the north.
  const clear = 0.62 + 0.16 * Math.exp(-(((Math.abs(lat) - 26) / 14) ** 2));
  return height * 1.05 * clear * 0.86;
}
/** kWh a year from one kilowatt of panels. */
export function sunYear(lat: number): number {
  let sum = 0;
  for (let day = 0; day < 365; day += 5)
    for (let hour = 0; hour < 24; hour++) sum += sunAt(lat, 0, (day * 24 + hour) * HOUR) * 5;
  return sum;
}

/* ------------------------------------------------------- noise ---------------------------------------------------- */

/** Sound power of the machines outside, dB. A hundred kilowatts of heat is one row of condensers. */
const FANS = { air: 86, evaporative: 82, liquid: 79 };
export function soundPower(
  { cooling, acoustics }: Pick<Plant, 'cooling' | 'acoustics'>,
  heatKw: number,
  generatorKw = 0
): number {
  const fans = heatKw > 0 ? FANS[cooling.kind] + 10 * Math.log10(heatKw / 100) : 0;
  const engines = generatorKw > 0 ? 101 + 10 * Math.log10(generatorKw / 1000) : 0;
  return addDb(fans, engines) - (acoustics.screened ? 9 : 0);
}
export const addDb = (a: number, b: number): number =>
  a <= 0 ? b : b <= 0 ? a : 10 * Math.log10(10 ** (a / 10) + 10 ** (b / 10));
/** Six decibels less with every doubling of the distance, over hard ground. */
export const heardAt = (soundPowerDb: number, metres: number): number =>
  Math.max(0, soundPowerDb - 20 * Math.log10(Math.max(1, metres)) - 8);

/* ----------------------------------------------------- the whole chain --------------------------------------------- */

export interface Load {
  /** Servers of the player at full speed and doing nothing, kW. */
  fullKw: number;
  idleKw: number;
  /** Same by rack. */
  racks: { rack: number; fullKw: number; idleKw: number; trippedAt?: Ms }[];
  rackKw: number;
  /** Equipment of tenants: not the player's to slow down. */
  tenantsKw: number;
}

const SETPOINT = { air: 22, evaporative: 23, liquid: 24 };
/** Panels, lights, fibre room, cables between the meter and the hall. */
const AUX = 0.02;
const CABLES = 0.015;

/** What the meter counts for an IT load, solar not subtracted. */
export function meterKw(plant: Plant, itKw: number, outsideC: number): { total: number; cooling: number } {
  const heat = itKw / plant.ups.efficiency;
  const cooling = heat / coefficient(plant.cooling.kind, outsideC);
  return { total: (heat + cooling + itKw * AUX) * (1 + CABLES), cooling };
}

const stageOf = (
  id: PowerStage['id'],
  label: string,
  load: number,
  limit: number,
  unit: PowerStage['unit'] = 'kW',
  off = false
): PowerStage => {
  const share = load / Math.max(0.001, limit);
  return {
    id,
    label,
    load,
    limit,
    unit,
    state: off ? 'off' : share > 1.02 ? 'over' : share > 0.85 ? 'high' : 'ok'
  };
};

export interface Supply {
  source: PowerChain['source'];
  upsTripped?: boolean;
  /** Other halls of the same owner on the same line. */
  alsoKw?: number;
}

export function chainAt(
  plant: Plant,
  load: Load,
  at: Ms,
  outsideC: number,
  supply: Supply = { source: 'grid' }
): PowerChain {
  const dead = supply.source === 'none' || supply.upsTripped;
  const live = load.racks.filter((r) => !r.trippedAt);
  const own = live.reduce((sum, r) => ({ full: sum.full + r.fullKw, idle: sum.idle + r.idleKw }), {
    full: 0,
    idle: 0
  });
  const tenantsKw = dead ? 0 : load.tenantsKw;
  const itAt = (speed: number): number =>
    dead ? 0 : (speed === 0 ? 0 : own.idle + (own.full - own.idle) * speed) + tenantsKw;

  const coolingLimitKw = coolingLimit(plant, outsideC);
  const heatAt = (speed: number): number => itAt(speed) / plant.ups.efficiency;
  const setpoint = SETPOINT[plant.cooling.kind];
  const thermal = dead ? 1 : settleSpeed(heatAt, coolingLimitKw, setpoint);

  const solarKw = supply.source === 'none' ? 0 : plant.solarKwp * sunAt(plant.lat, plant.lon, at);
  const curtailed = plant.curtail && plant.curtail.until > at ? plant.curtail.kw : Infinity;
  const caps: { kw: number; because: PowerChain['because'] }[] = [
    { kw: plant.capKw ?? Infinity, because: 'cap' },
    { kw: curtailed, because: 'curtailment' }
  ];
  const tightest = caps.sort((a, b) => a.kw - b.kw)[0];
  const capped = speedFor((speed) => meterKw(plant, itAt(speed), outsideC).total - solarKw, tightest.kw);
  const speed = Math.min(thermal, capped);

  const itKw = itAt(speed);
  const meter = meterKw(plant, itKw, outsideC);
  const facilityKw = dead ? 0 : Math.max(0, meter.total - solarKw);
  const fromGrid = supply.source === 'grid';
  const othersKw = othersAt(plant, at, outsideC) + (supply.alsoKw ?? 0);
  const streetKw = othersKw + (fromGrid ? facilityKw : 0);
  const street = streetKw / plant.feeder.limitKw;
  const generatorsKw = plant.generators.units * plant.generators.unitKw;
  const heatKw = itKw / plant.ups.efficiency;
  const sound = soundPower(plant, heatKw, supply.source === 'generators' ? meter.total : 0);

  return {
    at,
    source: supply.source,
    outsideC,
    inletC:
      speed === 0 && thermal === 0 ? SHUTDOWN_C : inletAt(setpoint, heatKw / Math.max(0.1, coolingLimitKw)),
    itKw,
    tenantsKw,
    coolingKw: meter.cooling,
    lossesKw: Math.max(0, meter.total - meter.cooling - itKw),
    solarKw,
    facilityKw,
    pue: itKw > 0 ? meter.total / itKw : meterKw(plant, 1, outsideC).total,
    speed,
    because: speed === 1 ? undefined : thermal <= capped ? 'heat' : tightest.because,
    coolingLimitKw,
    stages: [
      stageOf(
        'feeder',
        `${plant.feeder.name}, ${plant.feeder.kv} kV`,
        streetKw,
        plant.feeder.limitKw,
        'kW',
        !fromGrid
      ),
      stageOf(
        'contract',
        'Agreed with the utility',
        fromGrid ? facilityKw : 0,
        plant.contractKw,
        'kW',
        !fromGrid
      ),
      stageOf(
        'transformer',
        `Transformer${plant.secondFeeder ? 's, two feeds' : ''}`,
        (fromGrid ? facilityKw : 0) / plant.powerFactor,
        plant.transformerKva,
        'kVA',
        !fromGrid
      ),
      stageOf(
        'generators',
        `${plant.generators.units || 'No'} ${plant.generators.units === 1 ? 'generator' : 'generators'}`,
        supply.source === 'generators' ? meter.total : 0,
        generatorsKw || 0.001,
        'kW',
        supply.source !== 'generators'
      ),
      stageOf(
        'ups',
        `UPS, ${plant.ups.units} x ${plant.ups.unitKw} kW`,
        itKw,
        plant.ups.units * plant.ups.unitKw,
        'kW',
        dead
      ),
      stageOf('cooling', 'Cooling', heatKw, coolingLimitKw)
    ],
    racks: load.racks.map((r) => ({
      rack: r.rack,
      kw: dead || r.trippedAt || speed === 0 ? 0 : r.idleKw + (r.fullKw - r.idleKw) * speed,
      limitKw: load.rackKw,
      trippedAt: r.trippedAt
    })),
    street: { othersKw, totalKw: streetKw, share: street, voltage: voltageAt(street) },
    noise: {
      boundaryDb: heardAt(sound, plant.acoustics.boundaryM),
      homesDb: heardAt(sound, plant.acoustics.homesM),
      limitDb: plant.acoustics.nightLimitDb
    },
    waterM3Day: plant.cooling.kind === 'evaporative' ? (heatKw * 24 * 1.8) / 1000 : 0
  };
}

/** Highest speed at which `kw(speed)` stays within a limit. Idle servers can only be switched off, not slowed further. */
function speedFor(kw: (speed: number) => number, limit: number): number {
  if (kw(1) <= limit) return 1;
  const slow = 0.15;
  const [least, most] = [kw(slow), kw(1)];
  return least >= limit ? slow : slow + ((limit - least) / (most - least)) * (1 - slow);
}

/** How long a site carries itself when the street is dark. */
export function endurance(
  plant: Plant,
  loadKw: number,
  upsMinutes: number
): { batteryMs: Ms; generators: boolean; generatorMs: Ms } {
  const needed = Math.max(1, loadKw);
  const carries = plant.generators.units * plant.generators.unitKw >= needed;
  return {
    batteryMs: Math.max(upsMinutes * MINUTE, (plant.battery.kwh / needed) * HOUR),
    generators: carries,
    // 0.27 litres a kilowatt-hour; with a supply contract the tanker comes in time.
    generatorMs: !carries
      ? 0
      : plant.generators.refuel
        ? Infinity
        : (plant.generators.litres / (0.27 * needed)) * HOUR
  };
}
